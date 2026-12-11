import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { BusinessRuleError, NotFoundError } from '../../../common/errors/domain-errors';
import { returningRows } from '../../../common/persistence/query-result';
import { applyStockChange, MovementType, StockPosition } from '../../../engine/inventory/stock-rules';
import { RuleViolation } from '../../../engine/shared/rule-violation';

export interface LedgerLine {
  productVariantId: string;
  storageLocationId: string;
  /** Signed whole units: positive adds stock, negative removes it. */
  quantity: number;
}

export interface LedgerPosting {
  organizationId: string;
  operationId: string;
  movementType: MovementType;
  referenceType: 'inventory_adjustment' | 'goods_receipt';
  referenceId: string;
  reason?: string | null;
  userId: string | null;
  lines: LedgerLine[];
}

export interface PostedMovement {
  id: string;
  lineNo: number;
  productVariantId: string;
  warehouseId: string;
  storageLocationId: string;
  quantity: number;
  balanceAfter: number;
}

/**
 * Port through which every module changes stock. Implementations must be
 * called with the caller's transaction so the movement, the balance update
 * and the business document commit or roll back together.
 */
export interface InventoryLedger {
  post(m: EntityManager, posting: LedgerPosting): Promise<PostedMovement[]>;
}

export const INVENTORY_LEDGER = Symbol('INVENTORY_LEDGER');

interface LocationRow {
  id: string;
  code: string;
  status: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_status: string;
}

/**
 * PostgreSQL implementation: validates SKUs and locations, locks the affected
 * balance rows in a deterministic order (avoids deadlocks), applies the engine's
 * stock rules, then writes balances and immutable movements.
 */
@Injectable()
export class PostgresInventoryLedger implements InventoryLedger {
  async post(m: EntityManager, p: LedgerPosting): Promise<PostedMovement[]> {
    if (p.lines.length === 0) throw new BusinessRuleError('A stock movement needs at least one line');

    const locationIds = [...new Set(p.lines.map((l) => l.storageLocationId))];
    // FOR SHARE: archiving a warehouse/location (which locks it for update and then
    // checks for stock) cannot interleave with a posting into it.
    const locations = await m.query<LocationRow[]>(
      `SELECT l.id, l.code, l.status, l.warehouse_id, w.code AS warehouse_code, w.status AS warehouse_status
         FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id
        WHERE l.organization_id = $1 AND l.id = ANY($2::uuid[])
        ORDER BY w.id, l.id
        FOR SHARE OF l, w`,
      [p.organizationId, locationIds],
    );
    const locationById = new Map(locations.map((l) => [l.id, l]));
    for (const id of locationIds) {
      const loc = locationById.get(id);
      if (!loc) throw new NotFoundError('Storage location', { storageLocationId: id });
      if (loc.warehouse_status !== 'active') {
        throw new BusinessRuleError(`Warehouse ${loc.warehouse_code} is archived`);
      }
      if (loc.status !== 'active') {
        throw new BusinessRuleError(`Location ${loc.warehouse_code} / ${loc.code} is archived`);
      }
    }

    const variantIds = [...new Set(p.lines.map((l) => l.productVariantId))];
    const variants = await m.query<Array<{ id: string; sku: string; status: string }>>(
      `SELECT id, sku, status FROM product_variants WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
      [p.organizationId, variantIds],
    );
    const variantById = new Map(variants.map((v) => [v.id, v]));
    for (const line of p.lines) {
      const v = variantById.get(line.productVariantId);
      if (!v) throw new NotFoundError('SKU', { productVariantId: line.productVariantId });
      if (line.quantity > 0 && v.status !== 'active') {
        throw new BusinessRuleError(`SKU ${v.sku} is archived and cannot receive stock`);
      }
    }

    // Lock (creating if needed) every affected balance row, in sorted key order.
    const keyOf = (l: LedgerLine) => `${l.productVariantId}|${l.storageLocationId}`;
    const keys = [...new Set(p.lines.map(keyOf))].sort();
    const balances = new Map<string, StockPosition & { id: string }>();
    for (const key of keys) {
      const [variantId, locationId] = key.split('|');
      const warehouseId = locationById.get(locationId)!.warehouse_id;
      await m.query(
        `INSERT INTO inventory_balances (organization_id, product_variant_id, warehouse_id, storage_location_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (organization_id, product_variant_id, storage_location_id) DO NOTHING`,
        [p.organizationId, variantId, warehouseId, locationId],
      );
      const [row] = await m.query<Array<{ id: string; on_hand: number; reserved: number; blocked: number }>>(
        `SELECT id, on_hand, reserved, blocked FROM inventory_balances
          WHERE organization_id = $1 AND product_variant_id = $2 AND storage_location_id = $3
          FOR UPDATE`,
        [p.organizationId, variantId, locationId],
      );
      balances.set(key, { id: row.id, onHand: row.on_hand, reserved: row.reserved, blocked: row.blocked });
    }

    // Apply the stock rules line by line (a line may hit a key already changed above).
    const planned = p.lines.map((line, index) => {
      const key = keyOf(line);
      const before = balances.get(key)!;
      let after: StockPosition;
      try {
        after = applyStockChange(before, line.quantity);
      } catch (e) {
        if (e instanceof RuleViolation) {
          const loc = locationById.get(line.storageLocationId)!;
          const sku = variantById.get(line.productVariantId)!.sku;
          throw new RuleViolation(e.rule, `${sku} at ${loc.warehouse_code} / ${loc.code}: ${e.message}`, {
            ...e.details,
            sku,
          });
        }
        throw e;
      }
      balances.set(key, { ...before, ...after });
      return { line, lineNo: index + 1, balanceAfter: after.onHand, key };
    });

    for (const key of keys) {
      const b = balances.get(key)!;
      await m.query(
        `UPDATE inventory_balances SET on_hand = $2, version = version + 1, updated_at = now() WHERE id = $1`,
        [b.id, b.onHand],
      );
    }

    const posted: PostedMovement[] = [];
    for (const { line, lineNo, balanceAfter } of planned) {
      const warehouseId = locationById.get(line.storageLocationId)!.warehouse_id;
      const result: unknown = await m.query(
        `INSERT INTO stock_movements
           (organization_id, operation_id, line_no, movement_type, product_variant_id, warehouse_id,
            storage_location_id, quantity, balance_after, reference_type, reference_id, reason, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id`,
        [
          p.organizationId,
          p.operationId,
          lineNo,
          p.movementType,
          line.productVariantId,
          warehouseId,
          line.storageLocationId,
          line.quantity,
          balanceAfter,
          p.referenceType,
          p.referenceId,
          p.reason ?? null,
          p.userId,
        ],
      );
      const [row] = returningRows<{ id: string }>(result);
      posted.push({
        id: String(row.id),
        lineNo,
        productVariantId: line.productVariantId,
        warehouseId,
        storageLocationId: line.storageLocationId,
        quantity: line.quantity,
        balanceAfter,
      });
    }
    return posted;
  }
}
