import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { likePattern, pageOffset, toPage } from '../../../common/pagination/pagination';
import { LOCATION_PATHS_CTE, SqlWhere } from '../../../common/persistence/sql-where';
import { reconcile, ReconciliationIssue } from '../../../engine/inventory/stock-rules';
import { BalanceQueryDto, MovementQueryDto } from '../api/inventory.dto';

export interface BalanceView {
  id: string;
  productVariantId: string;
  sku: string;
  variantName: string;
  productId: string;
  productName: string;
  unitOfMeasure: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  storageLocationId: string;
  locationCode: string;
  locationPath: string;
  onHand: number;
  reserved: number;
  blocked: number;
  available: number;
  updatedAt: string;
}

export interface MovementView {
  id: string;
  operationId: string;
  movementType: string;
  productVariantId: string;
  sku: string;
  productName: string;
  warehouseCode: string;
  storageLocationId: string;
  locationPath: string;
  quantity: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: string;
  referenceNumber: string | null;
  reason: string | null;
  createdBy: string | null;
  occurredAt: string;
}

export interface AdjustmentView {
  id: string;
  operationId: string;
  kind: string;
  productVariantId: string;
  storageLocationId: string;
  quantity: number;
  reason: string | null;
  createdAt: string;
  movements: MovementView[];
}

/** Read side of the inventory module (balances, movements, reconciliation). */
@Injectable()
export class InventoryRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async balances(organizationId: string, q: BalanceQueryDto) {
    const where = new SqlWhere('b.organization_id = ?', organizationId)
      .andIf(q.productVariantId, 'b.product_variant_id = ?', q.productVariantId)
      .andIf(q.warehouseId, 'b.warehouse_id = ?', q.warehouseId)
      .andIf(q.storageLocationId, 'b.storage_location_id = ?', q.storageLocationId);
    if (!q.includeZero) where.and('b.on_hand > 0');
    if (q.search) {
      const s = likePattern(q.search);
      where.and('(v.sku ILIKE ? OR v.name ILIKE ? OR p.name ILIKE ?)', s, s, s);
    }
    const from = `FROM inventory_balances b
      JOIN product_variants v ON v.id = b.product_variant_id
      JOIN products p ON p.id = v.product_id
      JOIN units_of_measure u ON u.id = v.unit_of_measure_id
      JOIN warehouses w ON w.id = b.warehouse_id
      JOIN storage_locations l ON l.id = b.storage_location_id
      JOIN location_paths lp ON lp.id = b.storage_location_id`;
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `WITH RECURSIVE ${LOCATION_PATHS_CTE} SELECT COUNT(*) AS count ${from} WHERE ${where.sql}`,
      where.params,
    );
    const rows = await this.dataSource.query<Array<Record<string, unknown>>>(
      `WITH RECURSIVE ${LOCATION_PATHS_CTE}
       SELECT b.id, b.product_variant_id, v.sku, v.name AS variant_name, p.id AS product_id, p.name AS product_name,
              u.code AS uom, w.id AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              l.id AS location_id, l.code AS location_code, lp.path, b.on_hand, b.reserved, b.blocked, b.updated_at
       ${from} WHERE ${where.sql}
       ORDER BY v.sku, w.code, lp.path
       LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      where.params,
    );
    return toPage(rows.map(toBalanceView), Number(count), q);
  }

  async movements(organizationId: string, q: MovementQueryDto, m: EntityManager = this.dataSource.manager) {
    const where = new SqlWhere('sm.organization_id = ?', organizationId)
      .andIf(q.productVariantId, 'sm.product_variant_id = ?', q.productVariantId)
      .andIf(q.warehouseId, 'sm.warehouse_id = ?', q.warehouseId)
      .andIf(q.storageLocationId, 'sm.storage_location_id = ?', q.storageLocationId)
      .andIf(q.movementType, 'sm.movement_type = ?', q.movementType)
      .andIf(q.referenceId, 'sm.reference_id = ?', q.referenceId)
      .andIf(q.from, 'sm.occurred_at >= ?::date', q.from)
      .andIf(q.to, `sm.occurred_at < (?::date + interval '1 day')`, q.to);
    if (q.search) {
      const s = likePattern(q.search);
      where.and('(v.sku ILIKE ? OR p.name ILIKE ? OR gr.number ILIKE ?)', s, s, s);
    }
    const from = `FROM stock_movements sm
      JOIN product_variants v ON v.id = sm.product_variant_id
      JOIN products p ON p.id = v.product_id
      JOIN warehouses w ON w.id = sm.warehouse_id
      JOIN location_paths lp ON lp.id = sm.storage_location_id
      LEFT JOIN goods_receipts gr ON sm.reference_type = 'goods_receipt' AND gr.id = sm.reference_id
      LEFT JOIN users usr ON usr.id = sm.created_by`;
    const [{ count }] = await m.query<Array<{ count: string }>>(
      `WITH RECURSIVE ${LOCATION_PATHS_CTE} SELECT COUNT(*) AS count ${from} WHERE ${where.sql}`,
      where.params,
    );
    const rows = await m.query<Array<Record<string, unknown>>>(
      `WITH RECURSIVE ${LOCATION_PATHS_CTE}
       SELECT sm.id, sm.operation_id, sm.movement_type, sm.product_variant_id, v.sku, p.name AS product_name,
              w.code AS warehouse_code, sm.storage_location_id, lp.path, sm.quantity, sm.balance_after,
              sm.reference_type, sm.reference_id, gr.number AS reference_number, sm.reason,
              usr.email AS created_by, sm.occurred_at
       ${from} WHERE ${where.sql}
       ORDER BY sm.id DESC
       LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      where.params,
    );
    return toPage(rows.map(toMovementView), Number(count), q);
  }

  async adjustment(organizationId: string, id: string, m: EntityManager = this.dataSource.manager) {
    const [row] = await m.query<Array<Record<string, unknown>>>(
      `SELECT id, operation_id, kind, product_variant_id, storage_location_id, quantity, reason, created_at
         FROM inventory_adjustments WHERE organization_id = $1 AND id = $2`,
      [organizationId, id],
    );
    if (!row) return null;
    const movements = await this.movements(
      organizationId,
      Object.assign(new MovementQueryDto(), { referenceId: id, pageSize: 100 }),
      m,
    );
    const view: AdjustmentView = {
      id: row.id as string,
      operationId: row.operation_id as string,
      kind: row.kind as string,
      productVariantId: row.product_variant_id as string,
      storageLocationId: row.storage_location_id as string,
      quantity: row.quantity as number,
      reason: row.reason as string | null,
      createdAt: (row.created_at as Date).toISOString(),
      movements: movements.items,
    };
    return view;
  }

  /** Compare every balance with the ledger it is derived from. */
  async reconcile(organizationId: string) {
    const rows = await this.dataSource.query<
      Array<{
        key: string;
        on_hand: number;
        movement_total: string | null;
        last_balance: number | null;
        sku: string;
        path: string;
        warehouse_code: string;
      }>
    >(
      `WITH RECURSIVE ${LOCATION_PATHS_CTE},
       ledger AS (
         SELECT product_variant_id, storage_location_id, SUM(quantity) AS total, MAX(id) AS last_id
           FROM stock_movements WHERE organization_id = $1
          GROUP BY product_variant_id, storage_location_id
       )
       SELECT b.product_variant_id || '|' || b.storage_location_id AS key, b.on_hand,
              lg.total AS movement_total, last.balance_after AS last_balance,
              v.sku, lp.path, w.code AS warehouse_code
         FROM inventory_balances b
         JOIN product_variants v ON v.id = b.product_variant_id
         JOIN warehouses w ON w.id = b.warehouse_id
         JOIN location_paths lp ON lp.id = b.storage_location_id
         LEFT JOIN ledger lg ON lg.product_variant_id = b.product_variant_id AND lg.storage_location_id = b.storage_location_id
         LEFT JOIN stock_movements last ON last.id = lg.last_id
        WHERE b.organization_id = $1`,
      [organizationId],
    );
    const labels = new Map(rows.map((r) => [r.key, `${r.sku} @ ${r.warehouse_code} / ${r.path}`]));
    const issues: Array<ReconciliationIssue & { label: string }> = reconcile(
      rows.map((r) => ({
        key: r.key,
        onHand: r.on_hand,
        movementTotal: Number(r.movement_total ?? 0),
        lastBalanceAfter: r.last_balance,
      })),
    ).map((i) => ({ ...i, label: labels.get(i.key)! }));
    const [{ movements }] = await this.dataSource.query<Array<{ movements: string }>>(
      `SELECT COUNT(*) AS movements FROM stock_movements WHERE organization_id = $1`,
      [organizationId],
    );
    return {
      checkedAt: new Date().toISOString(),
      balancesChecked: rows.length,
      movementsChecked: Number(movements),
      consistent: issues.length === 0,
      issues,
    };
  }

  /** True when any stock is held in the warehouse or location (used by archival guards). */
  async holdsStock(
    m: EntityManager,
    organizationId: string,
    scope: { warehouseId?: string; storageLocationId?: string },
  ): Promise<boolean> {
    const where = new SqlWhere('organization_id = ?', organizationId)
      .and('(on_hand > 0 OR reserved > 0 OR blocked > 0)')
      .andIf(scope.warehouseId, 'warehouse_id = ?', scope.warehouseId)
      .andIf(scope.storageLocationId, 'storage_location_id = ?', scope.storageLocationId);
    const rows = await m.query<unknown[]>(
      `SELECT 1 FROM inventory_balances WHERE ${where.sql} LIMIT 1`,
      where.params,
    );
    return rows.length > 0;
  }
}

function toBalanceView(r: Record<string, unknown>): BalanceView {
  const onHand = r.on_hand as number;
  const reserved = r.reserved as number;
  const blocked = r.blocked as number;
  return {
    id: r.id as string,
    productVariantId: r.product_variant_id as string,
    sku: r.sku as string,
    variantName: r.variant_name as string,
    productId: r.product_id as string,
    productName: r.product_name as string,
    unitOfMeasure: r.uom as string,
    warehouseId: r.warehouse_id as string,
    warehouseCode: r.warehouse_code as string,
    warehouseName: r.warehouse_name as string,
    storageLocationId: r.location_id as string,
    locationCode: r.location_code as string,
    locationPath: r.path as string,
    onHand,
    reserved,
    blocked,
    available: onHand - reserved - blocked,
    updatedAt: (r.updated_at as Date).toISOString(),
  };
}

function toMovementView(r: Record<string, unknown>): MovementView {
  return {
    id: String(r.id),
    operationId: r.operation_id as string,
    movementType: r.movement_type as string,
    productVariantId: r.product_variant_id as string,
    sku: r.sku as string,
    productName: r.product_name as string,
    warehouseCode: r.warehouse_code as string,
    storageLocationId: r.storage_location_id as string,
    locationPath: r.path as string,
    quantity: r.quantity as number,
    balanceAfter: r.balance_after as number,
    referenceType: r.reference_type as string,
    referenceId: r.reference_id as string,
    referenceNumber: (r.reference_number as string | null) ?? null,
    reason: r.reason as string | null,
    createdBy: r.created_by as string | null,
    occurredAt: (r.occurred_at as Date).toISOString(),
  };
}
