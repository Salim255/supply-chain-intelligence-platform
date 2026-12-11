import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type { TenantContext } from '../../../common/auth/request-context';
import { optionalText } from '../../../common/domain/codes';
import { BusinessRuleError, NotFoundError } from '../../../common/errors/domain-errors';
import { nextDocumentNumber } from '../../../common/persistence/document-numbers';
import { returningRows } from '../../../common/persistence/query-result';
import {
  assertCustomerCanOrder,
  assertSalesDraft,
  SalesOrderStatus,
} from '../../../engine/sales/sales-order-rules';
import { lineAmount, sumAmounts } from '../../../engine/shared/money';
import { AuditService } from '../../audit/audit.service';
import {
  CreateSalesOrderDto,
  SalesOrderLineDto,
  UpdateSalesOrderDto,
  UpdateSalesOrderLineDto,
} from '../api/sales.dto';
import { SalesOrderView, SalesRepository } from '../persistence/sales.repository';

interface LockedOrder {
  id: string;
  number: string;
  status: SalesOrderStatus;
  customer_id: string;
}

/**
 * Draft sales orders. Nothing here touches inventory: drafts capture demand and
 * pricing only (stock reservation and fulfilment are future engine work).
 */
@Injectable()
export class SalesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly repository: SalesRepository,
    private readonly audit: AuditService,
  ) {}

  private record(
    m: EntityManager,
    ctx: TenantContext,
    action: string,
    id: string,
    summary: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(
      {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action,
        entityType: 'sales_order',
        entityId: id,
        summary,
        metadata,
        ip: ctx.ip,
      },
      m,
    );
  }

  private async lockOrder(m: EntityManager, ctx: TenantContext, id: string): Promise<LockedOrder> {
    const [so] = await m.query<LockedOrder[]>(
      `SELECT id, number, status, customer_id FROM sales_orders WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
      [ctx.organizationId, id],
    );
    if (!so) throw new NotFoundError('Sales order');
    return so;
  }

  private async assertShippingAddress(
    m: EntityManager,
    customerId: string,
    addressId: string,
  ): Promise<void> {
    const [a] = await m.query<Array<{ address_type: string }>>(
      `SELECT address_type FROM customer_addresses WHERE customer_id = $1 AND id = $2`,
      [customerId, addressId],
    );
    if (!a) throw new BusinessRuleError("The shipping address must be one of the customer's addresses");
    if (a.address_type !== 'shipping') throw new BusinessRuleError('Select a shipping address');
  }

  private async recalculateTotal(m: EntityManager, orderId: string): Promise<void> {
    const lines = await m.query<Array<{ line_total: string }>>(
      `SELECT line_total FROM sales_order_lines WHERE sales_order_id = $1`,
      [orderId],
    );
    await m.query(`UPDATE sales_orders SET total_amount = $2, updated_at = now() WHERE id = $1`, [
      orderId,
      sumAmounts(lines.map((l) => l.line_total)),
    ]);
  }

  private async insertLine(
    m: EntityManager,
    ctx: TenantContext,
    orderId: string,
    dto: SalesOrderLineDto,
  ): Promise<void> {
    const [variant] = await m.query<Array<{ sku: string; status: string }>>(
      `SELECT sku, status FROM product_variants WHERE organization_id = $1 AND id = $2`,
      [ctx.organizationId, dto.productVariantId],
    );
    if (!variant) throw new NotFoundError('SKU');
    if (variant.status !== 'active') throw new BusinessRuleError(`SKU ${variant.sku} is archived`);
    const [{ next }] = await m.query<Array<{ next: number }>>(
      `SELECT COALESCE(MAX(line_no), 0) + 1 AS next FROM sales_order_lines WHERE sales_order_id = $1`,
      [orderId],
    );
    await m.query(
      `INSERT INTO sales_order_lines (organization_id, sales_order_id, line_no, product_variant_id, quantity, unit_price, line_total)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        ctx.organizationId,
        orderId,
        next,
        dto.productVariantId,
        dto.quantity,
        dto.unitPrice,
        lineAmount(dto.quantity, dto.unitPrice),
      ],
    );
  }

  create(ctx: TenantContext, dto: CreateSalesOrderDto): Promise<SalesOrderView> {
    return this.dataSource.transaction(async (m) => {
      const [customer] = await m.query<Array<{ id: string; code: string; status: string; currency: string }>>(
        `SELECT id, code, status, currency FROM customers WHERE organization_id = $1 AND id = $2`,
        [ctx.organizationId, dto.customerId],
      );
      if (!customer) throw new NotFoundError('Customer');
      assertCustomerCanOrder(customer);
      let shippingAddressId = dto.shippingAddressId ?? null;
      if (shippingAddressId) {
        await this.assertShippingAddress(m, customer.id, shippingAddressId);
      } else {
        const [def] = await m.query<Array<{ id: string }>>(
          `SELECT id FROM customer_addresses WHERE customer_id = $1 AND address_type = 'shipping' AND is_default`,
          [customer.id],
        );
        shippingAddressId = def?.id ?? null;
      }
      const number = await nextDocumentNumber(m, ctx.organizationId, 'sales_order');
      const [row] = await m.query<Array<{ id: string }>>(
        `INSERT INTO sales_orders
           (organization_id, number, customer_id, shipping_address_id, currency, requested_date, customer_reference, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          ctx.organizationId,
          number,
          customer.id,
          shippingAddressId,
          customer.currency,
          dto.requestedDate ?? null,
          optionalText(dto.customerReference),
          optionalText(dto.notes),
          ctx.userId,
        ],
      );
      for (const line of dto.lines ?? []) await this.insertLine(m, ctx, row.id, line);
      await this.recalculateTotal(m, row.id);
      await this.record(m, ctx, 'sales_order.created', row.id, `${number} for customer ${customer.code}`);
      return this.repository.get(ctx.organizationId, row.id, m);
    });
  }

  update(ctx: TenantContext, id: string, dto: UpdateSalesOrderDto): Promise<SalesOrderView> {
    return this.dataSource.transaction(async (m) => {
      const so = await this.lockOrder(m, ctx, id);
      assertSalesDraft(so.status);
      if (dto.shippingAddressId) await this.assertShippingAddress(m, so.customer_id, dto.shippingAddressId);
      await m.query(
        `UPDATE sales_orders SET
           shipping_address_id = CASE WHEN $2::boolean THEN $3::uuid ELSE shipping_address_id END,
           requested_date = CASE WHEN $4::boolean THEN $5::date ELSE requested_date END,
           customer_reference = CASE WHEN $6::boolean THEN $7 ELSE customer_reference END,
           notes = CASE WHEN $8::boolean THEN $9 ELSE notes END,
           updated_at = now()
         WHERE id = $1`,
        [
          id,
          dto.shippingAddressId !== undefined,
          dto.shippingAddressId ?? null,
          dto.requestedDate !== undefined,
          dto.requestedDate ?? null,
          dto.customerReference !== undefined,
          optionalText(dto.customerReference),
          dto.notes !== undefined,
          optionalText(dto.notes),
        ],
      );
      await this.record(m, ctx, 'sales_order.updated', id, so.number);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  addLine(ctx: TenantContext, id: string, dto: SalesOrderLineDto): Promise<SalesOrderView> {
    return this.dataSource.transaction(async (m) => {
      const so = await this.lockOrder(m, ctx, id);
      assertSalesDraft(so.status);
      await this.insertLine(m, ctx, id, dto);
      await this.recalculateTotal(m, id);
      await this.record(m, ctx, 'sales_order.line_added', id, so.number, {
        productVariantId: dto.productVariantId,
        quantity: dto.quantity,
      });
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  updateLine(
    ctx: TenantContext,
    id: string,
    lineId: string,
    dto: UpdateSalesOrderLineDto,
  ): Promise<SalesOrderView> {
    return this.dataSource.transaction(async (m) => {
      const so = await this.lockOrder(m, ctx, id);
      assertSalesDraft(so.status);
      const [line] = await m.query<Array<{ quantity: number; unit_price: string }>>(
        `SELECT quantity, unit_price FROM sales_order_lines WHERE sales_order_id = $1 AND id = $2`,
        [id, lineId],
      );
      if (!line) throw new NotFoundError('Sales order line');
      const quantity = dto.quantity ?? line.quantity;
      const unitPrice = dto.unitPrice ?? line.unit_price;
      await m.query(
        `UPDATE sales_order_lines SET quantity = $2, unit_price = $3, line_total = $4, updated_at = now() WHERE id = $1`,
        [lineId, quantity, unitPrice, lineAmount(quantity, unitPrice)],
      );
      await this.recalculateTotal(m, id);
      await this.record(m, ctx, 'sales_order.line_updated', id, so.number, { lineId, quantity, unitPrice });
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  removeLine(ctx: TenantContext, id: string, lineId: string): Promise<SalesOrderView> {
    return this.dataSource.transaction(async (m) => {
      const so = await this.lockOrder(m, ctx, id);
      assertSalesDraft(so.status);
      const removed = returningRows(
        await m.query(`DELETE FROM sales_order_lines WHERE sales_order_id = $1 AND id = $2 RETURNING id`, [
          id,
          lineId,
        ]),
      );
      if (removed.length === 0) throw new NotFoundError('Sales order line');
      await this.recalculateTotal(m, id);
      await this.record(m, ctx, 'sales_order.line_removed', id, so.number, { lineId });
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  cancel(ctx: TenantContext, id: string): Promise<SalesOrderView> {
    return this.dataSource.transaction(async (m) => {
      const so = await this.lockOrder(m, ctx, id);
      assertSalesDraft(so.status);
      await m.query(
        `UPDATE sales_orders SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1`,
        [id],
      );
      await this.record(m, ctx, 'sales_order.cancelled', id, so.number);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }
}
