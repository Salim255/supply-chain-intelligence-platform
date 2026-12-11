import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type { TenantContext } from '../../../common/auth/request-context';
import { optionalText } from '../../../common/domain/codes';
import { BusinessRuleError, NotFoundError } from '../../../common/errors/domain-errors';
import { isUniqueViolation } from '../../../common/errors/postgres-errors';
import { nextDocumentNumber } from '../../../common/persistence/document-numbers';
import { assertSameRequest, requestHash } from '../../../common/persistence/idempotency';
import { returningRows } from '../../../common/persistence/query-result';
import {
  assertDraft,
  assertTransition,
  orderLineTotal,
  orderTotal,
  OrderLineState,
  planReceipt,
  PurchaseOrderStatus,
} from '../../../engine/purchasing/purchase-order-rules';
import { AuditService } from '../../audit/audit.service';
import { INVENTORY_LEDGER, InventoryLedger } from '../../inventory/application/inventory-ledger';
import {
  CreatePurchaseOrderDto,
  CreateReceiptDto,
  PurchaseOrderLineDto,
  UpdatePurchaseOrderDto,
  UpdatePurchaseOrderLineDto,
} from '../api/purchasing.dto';
import {
  GoodsReceiptView,
  PurchaseOrderView,
  PurchasingRepository,
} from '../persistence/purchasing.repository';

interface LockedOrder {
  id: string;
  number: string;
  status: PurchaseOrderStatus;
  supplier_id: string;
  warehouse_id: string;
  currency: string;
}

export interface ReceiptResult {
  replayed: boolean;
  receipt: GoodsReceiptView;
  purchaseOrder: PurchaseOrderView;
}

@Injectable()
export class PurchasingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(INVENTORY_LEDGER) private readonly ledger: InventoryLedger,
    private readonly repository: PurchasingRepository,
    private readonly audit: AuditService,
  ) {}

  private record(
    m: EntityManager,
    ctx: TenantContext,
    action: string,
    entityType: string,
    entityId: string,
    summary: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(
      {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action,
        entityType,
        entityId,
        summary,
        metadata,
        ip: ctx.ip,
      },
      m,
    );
  }

  /** Lock the order row for the rest of the transaction (serialises edits, confirmations and receipts). */
  private async lockOrder(m: EntityManager, ctx: TenantContext, id: string): Promise<LockedOrder> {
    const [po] = await m.query<LockedOrder[]>(
      `SELECT id, number, status, supplier_id, warehouse_id, currency FROM purchase_orders
        WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
      [ctx.organizationId, id],
    );
    if (!po) throw new NotFoundError('Purchase order');
    return po;
  }

  private async assertActiveWarehouse(
    m: EntityManager,
    ctx: TenantContext,
    warehouseId: string,
  ): Promise<void> {
    const [w] = await m.query<Array<{ code: string; status: string }>>(
      `SELECT code, status FROM warehouses WHERE organization_id = $1 AND id = $2`,
      [ctx.organizationId, warehouseId],
    );
    if (!w) throw new NotFoundError('Warehouse');
    if (w.status !== 'active') throw new BusinessRuleError(`Warehouse ${w.code} is archived`);
  }

  private async supplier(m: EntityManager, ctx: TenantContext, supplierId: string) {
    const [s] = await m.query<Array<{ id: string; code: string; status: string; currency: string }>>(
      `SELECT id, code, status, currency FROM suppliers WHERE organization_id = $1 AND id = $2`,
      [ctx.organizationId, supplierId],
    );
    if (!s) throw new NotFoundError('Supplier');
    return s;
  }

  private assertSupplierUsable(s: { code: string; status: string }): void {
    if (s.status === 'archived') throw new BusinessRuleError(`Supplier ${s.code} is archived`);
    if (s.status === 'on_hold') throw new BusinessRuleError(`Supplier ${s.code} is on hold`);
  }

  private async recalculateTotal(m: EntityManager, orderId: string): Promise<void> {
    const lines = await m.query<Array<{ line_total: string }>>(
      `SELECT line_total FROM purchase_order_lines WHERE purchase_order_id = $1`,
      [orderId],
    );
    await m.query(`UPDATE purchase_orders SET total_amount = $2, updated_at = now() WHERE id = $1`, [
      orderId,
      orderTotal(lines.map((l) => l.line_total)),
    ]);
  }

  private async insertLine(
    m: EntityManager,
    ctx: TenantContext,
    po: LockedOrder,
    dto: PurchaseOrderLineDto,
  ): Promise<void> {
    const [variant] = await m.query<Array<{ sku: string; status: string }>>(
      `SELECT sku, status FROM product_variants WHERE organization_id = $1 AND id = $2`,
      [ctx.organizationId, dto.productVariantId],
    );
    if (!variant) throw new NotFoundError('SKU');
    if (variant.status !== 'active') throw new BusinessRuleError(`SKU ${variant.sku} is archived`);

    let unitPrice = dto.unitPrice;
    if (unitPrice === undefined) {
      const [offer] = await m.query<Array<{ purchase_price: string }>>(
        `SELECT purchase_price FROM supplier_products
          WHERE supplier_id = $1 AND product_variant_id = $2 AND status = 'active' AND currency = $3`,
        [po.supplier_id, dto.productVariantId, po.currency],
      );
      if (!offer) {
        throw new BusinessRuleError(
          `Enter a unit price for ${variant.sku}: the supplier has no ${po.currency} catalog price for it`,
        );
      }
      unitPrice = offer.purchase_price;
    }
    const [{ next }] = await m.query<Array<{ next: number }>>(
      `SELECT COALESCE(MAX(line_no), 0) + 1 AS next FROM purchase_order_lines WHERE purchase_order_id = $1`,
      [po.id],
    );
    await m.query(
      `INSERT INTO purchase_order_lines
         (organization_id, purchase_order_id, line_no, product_variant_id, quantity_ordered, unit_price, line_total)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        ctx.organizationId,
        po.id,
        next,
        dto.productVariantId,
        dto.quantity,
        unitPrice,
        orderLineTotal(dto.quantity, unitPrice),
      ],
    );
  }

  async create(ctx: TenantContext, dto: CreatePurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.dataSource.transaction(async (m) => {
      const supplier = await this.supplier(m, ctx, dto.supplierId);
      this.assertSupplierUsable(supplier);
      await this.assertActiveWarehouse(m, ctx, dto.warehouseId);
      const number = await nextDocumentNumber(m, ctx.organizationId, 'purchase_order');
      const [row] = await m.query<Array<{ id: string }>>(
        `INSERT INTO purchase_orders (organization_id, number, supplier_id, warehouse_id, currency, expected_date, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          ctx.organizationId,
          number,
          supplier.id,
          dto.warehouseId,
          supplier.currency,
          dto.expectedDate ?? null,
          optionalText(dto.notes),
          ctx.userId,
        ],
      );
      const po: LockedOrder = {
        id: row.id,
        number,
        status: 'draft',
        supplier_id: supplier.id,
        warehouse_id: dto.warehouseId,
        currency: supplier.currency,
      };
      for (const line of dto.lines ?? []) await this.insertLine(m, ctx, po, line);
      await this.recalculateTotal(m, po.id);
      await this.record(
        m,
        ctx,
        'purchase_order.created',
        'purchase_order',
        po.id,
        `${number} for supplier ${supplier.code}`,
      );
      return this.repository.getOrder(ctx.organizationId, po.id, m);
    });
  }

  async update(ctx: TenantContext, id: string, dto: UpdatePurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.dataSource.transaction(async (m) => {
      const po = await this.lockOrder(m, ctx, id);
      assertDraft(po.status);
      if (dto.warehouseId !== undefined) await this.assertActiveWarehouse(m, ctx, dto.warehouseId);
      await m.query(
        `UPDATE purchase_orders SET
           warehouse_id = COALESCE($2, warehouse_id),
           expected_date = CASE WHEN $3::boolean THEN $4::date ELSE expected_date END,
           notes = CASE WHEN $5::boolean THEN $6 ELSE notes END,
           updated_at = now()
         WHERE id = $1`,
        [
          id,
          dto.warehouseId ?? null,
          dto.expectedDate !== undefined,
          dto.expectedDate ?? null,
          dto.notes !== undefined,
          optionalText(dto.notes),
        ],
      );
      await this.record(m, ctx, 'purchase_order.updated', 'purchase_order', id, po.number);
      return this.repository.getOrder(ctx.organizationId, id, m);
    });
  }

  async addLine(ctx: TenantContext, id: string, dto: PurchaseOrderLineDto): Promise<PurchaseOrderView> {
    return this.dataSource.transaction(async (m) => {
      const po = await this.lockOrder(m, ctx, id);
      assertDraft(po.status);
      await this.insertLine(m, ctx, po, dto);
      await this.recalculateTotal(m, id);
      await this.record(m, ctx, 'purchase_order.line_added', 'purchase_order', id, po.number, {
        productVariantId: dto.productVariantId,
        quantity: dto.quantity,
      });
      return this.repository.getOrder(ctx.organizationId, id, m);
    });
  }

  async updateLine(
    ctx: TenantContext,
    id: string,
    lineId: string,
    dto: UpdatePurchaseOrderLineDto,
  ): Promise<PurchaseOrderView> {
    return this.dataSource.transaction(async (m) => {
      const po = await this.lockOrder(m, ctx, id);
      assertDraft(po.status);
      const [line] = await m.query<Array<{ quantity_ordered: number; unit_price: string }>>(
        `SELECT quantity_ordered, unit_price FROM purchase_order_lines WHERE purchase_order_id = $1 AND id = $2`,
        [id, lineId],
      );
      if (!line) throw new NotFoundError('Purchase order line');
      const quantity = dto.quantity ?? line.quantity_ordered;
      const unitPrice = dto.unitPrice ?? line.unit_price;
      await m.query(
        `UPDATE purchase_order_lines SET quantity_ordered = $2, unit_price = $3, line_total = $4, updated_at = now() WHERE id = $1`,
        [lineId, quantity, unitPrice, orderLineTotal(quantity, unitPrice)],
      );
      await this.recalculateTotal(m, id);
      await this.record(m, ctx, 'purchase_order.line_updated', 'purchase_order', id, po.number, {
        lineId,
        quantity,
        unitPrice,
      });
      return this.repository.getOrder(ctx.organizationId, id, m);
    });
  }

  async removeLine(ctx: TenantContext, id: string, lineId: string): Promise<PurchaseOrderView> {
    return this.dataSource.transaction(async (m) => {
      const po = await this.lockOrder(m, ctx, id);
      assertDraft(po.status);
      const removed = returningRows<{ id: string }>(
        await m.query(
          `DELETE FROM purchase_order_lines WHERE purchase_order_id = $1 AND id = $2 RETURNING id`,
          [id, lineId],
        ),
      );
      if (removed.length === 0) throw new NotFoundError('Purchase order line');
      await this.recalculateTotal(m, id);
      await this.record(m, ctx, 'purchase_order.line_removed', 'purchase_order', id, po.number, { lineId });
      return this.repository.getOrder(ctx.organizationId, id, m);
    });
  }

  async confirm(ctx: TenantContext, id: string): Promise<PurchaseOrderView> {
    return this.dataSource.transaction(async (m) => {
      const po = await this.lockOrder(m, ctx, id);
      assertTransition(po.status, 'confirmed', 0);
      const [{ lines }] = await m.query<Array<{ lines: string }>>(
        `SELECT COUNT(*) AS lines FROM purchase_order_lines WHERE purchase_order_id = $1`,
        [id],
      );
      if (Number(lines) === 0) throw new BusinessRuleError('Add at least one line before confirming');
      this.assertSupplierUsable(await this.supplier(m, ctx, po.supplier_id));
      await this.assertActiveWarehouse(m, ctx, po.warehouse_id);
      await m.query(
        `UPDATE purchase_orders SET status = 'confirmed', confirmed_at = now(), confirmed_by = $2, updated_at = now() WHERE id = $1`,
        [id, ctx.userId],
      );
      await this.record(m, ctx, 'purchase_order.confirmed', 'purchase_order', id, po.number);
      return this.repository.getOrder(ctx.organizationId, id, m);
    });
  }

  async cancel(ctx: TenantContext, id: string): Promise<PurchaseOrderView> {
    return this.dataSource.transaction(async (m) => {
      const po = await this.lockOrder(m, ctx, id);
      const [{ received }] = await m.query<Array<{ received: string }>>(
        `SELECT COALESCE(SUM(quantity_received), 0) AS received FROM purchase_order_lines WHERE purchase_order_id = $1`,
        [id],
      );
      assertTransition(po.status, 'cancelled', Number(received));
      await m.query(
        `UPDATE purchase_orders SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1`,
        [id],
      );
      await this.record(m, ctx, 'purchase_order.cancelled', 'purchase_order', id, po.number);
      return this.repository.getOrder(ctx.organizationId, id, m);
    });
  }

  /**
   * Receive goods against a confirmed order. Everything happens in one
   * transaction: receipt document, order line quantities, order status, stock
   * movements, balances and the audit record. Idempotent per operationId.
   */
  async receive(ctx: TenantContext, orderId: string, dto: CreateReceiptDto): Promise<ReceiptResult> {
    const notes = optionalText(dto.notes);
    const hash = requestHash({ purchaseOrderId: orderId, notes, lines: dto.lines });
    const replay = await this.findReceipt(ctx, dto.operationId, hash);
    if (replay) return replay;

    try {
      const receiptId = await this.dataSource.transaction(async (m) => {
        const po = await this.lockOrder(m, ctx, orderId);
        const lines = await m.query<
          Array<{
            id: string;
            line_no: number;
            product_variant_id: string;
            quantity_ordered: number;
            quantity_received: number;
            unit_price: string;
          }>
        >(
          `SELECT id, line_no, product_variant_id, quantity_ordered, quantity_received, unit_price
             FROM purchase_order_lines WHERE purchase_order_id = $1 ORDER BY line_no FOR UPDATE`,
          [orderId],
        );
        const state: OrderLineState[] = lines.map((l) => ({
          id: l.id,
          lineNo: l.line_no,
          quantityOrdered: l.quantity_ordered,
          quantityReceived: l.quantity_received,
        }));
        const plan = planReceipt(po.status, state, dto.lines);

        // Every target location must be in the order's destination warehouse.
        const locationIds = [...new Set(dto.lines.map((l) => l.storageLocationId))];
        const valid = await m.query<Array<{ id: string }>>(
          `SELECT id FROM storage_locations WHERE organization_id = $1 AND warehouse_id = $2 AND id = ANY($3::uuid[])`,
          [ctx.organizationId, po.warehouse_id, locationIds],
        );
        if (valid.length !== locationIds.length) {
          throw new BusinessRuleError(
            "Goods must be received into a location of the order's destination warehouse",
          );
        }

        const lineById = new Map(lines.map((l) => [l.id, l]));
        const locationFor = new Map(dto.lines.map((l) => [l.purchaseOrderLineId, l.storageLocationId]));
        const receiptLines = plan.lines.map((p) => {
          const line = lineById.get(p.line.id)!;
          return {
            line,
            quantity: p.quantity,
            receivedAfter: p.receivedAfter,
            storageLocationId: locationFor.get(p.line.id)!,
            lineTotal: orderLineTotal(p.quantity, line.unit_price),
          };
        });
        const total = orderTotal(receiptLines.map((l) => l.lineTotal));

        const number = await nextDocumentNumber(m, ctx.organizationId, 'goods_receipt');
        const [receipt] = await m.query<Array<{ id: string }>>(
          `INSERT INTO goods_receipts
             (organization_id, number, operation_id, request_hash, purchase_order_id, warehouse_id, notes,
              total_amount, currency, received_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            ctx.organizationId,
            number,
            dto.operationId,
            hash,
            orderId,
            po.warehouse_id,
            notes,
            total,
            po.currency,
            ctx.userId,
          ],
        );
        for (const l of receiptLines) {
          await m.query(
            `INSERT INTO goods_receipt_lines
               (organization_id, goods_receipt_id, purchase_order_line_id, product_variant_id, warehouse_id,
                storage_location_id, quantity, unit_price, line_total)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              ctx.organizationId,
              receipt.id,
              l.line.id,
              l.line.product_variant_id,
              po.warehouse_id,
              l.storageLocationId,
              l.quantity,
              l.line.unit_price,
              l.lineTotal,
            ],
          );
          await m.query(
            `UPDATE purchase_order_lines SET quantity_received = $2, updated_at = now() WHERE id = $1`,
            [l.line.id, l.receivedAfter],
          );
        }

        await this.ledger.post(m, {
          organizationId: ctx.organizationId,
          operationId: dto.operationId,
          movementType: 'receipt',
          referenceType: 'goods_receipt',
          referenceId: receipt.id,
          reason: `${number} for ${po.number}`,
          userId: ctx.userId,
          lines: receiptLines.map((l) => ({
            productVariantId: l.line.product_variant_id,
            storageLocationId: l.storageLocationId,
            quantity: l.quantity,
          })),
        });

        await m.query(`UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1`, [
          orderId,
          plan.statusAfter,
        ]);
        await this.record(
          m,
          ctx,
          'goods_receipt.posted',
          'goods_receipt',
          receipt.id,
          `${number} for ${po.number}`,
          {
            purchaseOrderId: orderId,
            units: receiptLines.reduce((n, l) => n + l.quantity, 0),
            totalAmount: total,
            currency: po.currency,
            orderStatusAfter: plan.statusAfter,
          },
        );
        return receipt.id;
      });
      return {
        replayed: false,
        receipt: await this.repository.getReceipt(ctx.organizationId, receiptId),
        purchaseOrder: await this.repository.getOrder(ctx.organizationId, orderId),
      };
    } catch (e) {
      if (isUniqueViolation(e, 'uq_goods_receipts_operation')) {
        const existing = await this.findReceipt(ctx, dto.operationId, hash);
        if (existing) return existing;
      }
      throw e;
    }
  }

  private async findReceipt(
    ctx: TenantContext,
    operationId: string,
    hash: string,
  ): Promise<ReceiptResult | null> {
    const [existing] = await this.dataSource.query<
      Array<{ id: string; request_hash: string; purchase_order_id: string }>
    >(
      `SELECT id, request_hash, purchase_order_id FROM goods_receipts WHERE organization_id = $1 AND operation_id = $2`,
      [ctx.organizationId, operationId],
    );
    if (!existing) return null;
    assertSameRequest(existing.request_hash, hash);
    return {
      replayed: true,
      receipt: await this.repository.getReceipt(ctx.organizationId, existing.id),
      purchaseOrder: await this.repository.getOrder(ctx.organizationId, existing.purchase_order_id),
    };
  }
}
