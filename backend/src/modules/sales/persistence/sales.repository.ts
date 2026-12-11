import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { likePattern, pageOffset, toPage } from '../../../common/pagination/pagination';
import { SqlWhere } from '../../../common/persistence/sql-where';
import { availabilityFor } from '../../../engine/sales/sales-order-rules';
import { SalesOrderListQueryDto } from '../api/sales.dto';

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string | null));

export interface SalesOrderView {
  id: string;
  number: string;
  status: 'draft' | 'cancelled';
  customer: { id: string; code: string; name: string };
  shippingAddress: {
    id: string;
    label: string | null;
    line1: string;
    city: string;
    countryCode: string;
  } | null;
  currency: string;
  orderDate: string;
  requestedDate: string | null;
  customerReference: string | null;
  notes: string | null;
  totalAmount: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lines: Array<{
    id: string;
    lineNo: number;
    productVariantId: string;
    sku: string;
    variantName: string;
    productName: string;
    unitOfMeasure: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
    /** Informational only: drafts never reserve stock. */
    availableNow: number;
    availability: 'available' | 'partial' | 'unavailable';
  }>;
}

@Injectable()
export class SalesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(organizationId: string, q: SalesOrderListQueryDto) {
    const where = new SqlWhere('so.organization_id = ?', organizationId)
      .andIf(q.status, 'so.status = ?', q.status)
      .andIf(q.customerId, 'so.customer_id = ?', q.customerId);
    if (q.search) {
      const s = likePattern(q.search);
      where.and(
        '(so.number ILIKE ? OR c.name ILIKE ? OR c.code ILIKE ? OR so.customer_reference ILIKE ?)',
        s,
        s,
        s,
        s,
      );
    }
    const from = 'FROM sales_orders so JOIN customers c ON c.id = so.customer_id';
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count ${from} WHERE ${where.sql}`,
      where.params,
    );
    const rows = await this.dataSource.query<Row[]>(
      `SELECT so.id, so.number, so.status, so.currency, so.order_date::text AS order_date,
              so.requested_date::text AS requested_date, so.customer_reference, so.total_amount, so.created_at,
              c.id AS customer_id, c.code AS customer_code, c.name AS customer_name,
              (SELECT COUNT(*) FROM sales_order_lines l WHERE l.sales_order_id = so.id) AS line_count,
              (SELECT COALESCE(SUM(quantity), 0) FROM sales_order_lines l WHERE l.sales_order_id = so.id) AS units
       ${from} WHERE ${where.sql}
       ORDER BY so.created_at ${q.sortDirection === 'asc' ? 'ASC' : 'DESC'}, so.number DESC
       LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      where.params,
    );
    return toPage(
      rows.map((r) => ({
        id: r.id as string,
        number: r.number as string,
        status: r.status as string,
        currency: r.currency as string,
        orderDate: r.order_date as string,
        requestedDate: r.requested_date as string | null,
        customerReference: r.customer_reference as string | null,
        totalAmount: r.total_amount as string,
        customer: {
          id: r.customer_id as string,
          code: r.customer_code as string,
          name: r.customer_name as string,
        },
        lineCount: Number(r.line_count),
        units: Number(r.units),
        createdAt: iso(r.created_at)!,
      })),
      Number(count),
      q,
    );
  }

  async get(
    organizationId: string,
    id: string,
    m: EntityManager = this.dataSource.manager,
  ): Promise<SalesOrderView> {
    const [so] = await m.query<Row[]>(
      `SELECT so.*, so.order_date::text AS order_date_text, so.requested_date::text AS requested_date_text,
              c.code AS customer_code, c.name AS customer_name, u.email AS created_by_email,
              a.label AS a_label, a.line1 AS a_line1, a.city AS a_city, a.country_code AS a_country
         FROM sales_orders so
         JOIN customers c ON c.id = so.customer_id
         LEFT JOIN customer_addresses a ON a.id = so.shipping_address_id
         LEFT JOIN users u ON u.id = so.created_by
        WHERE so.organization_id = $1 AND so.id = $2`,
      [organizationId, id],
    );
    if (!so) throw new NotFoundError('Sales order');
    const lines = await m.query<Row[]>(
      `SELECT l.id, l.line_no, l.product_variant_id, v.sku, v.name AS variant_name, p.name AS product_name,
              uom.code AS uom, l.quantity, l.unit_price, l.line_total,
              (SELECT COALESCE(SUM(b.on_hand - b.reserved - b.blocked), 0)
                 FROM inventory_balances b WHERE b.product_variant_id = l.product_variant_id) AS available
         FROM sales_order_lines l
         JOIN product_variants v ON v.id = l.product_variant_id
         JOIN products p ON p.id = v.product_id
         JOIN units_of_measure uom ON uom.id = v.unit_of_measure_id
        WHERE l.sales_order_id = $1
        ORDER BY l.line_no`,
      [id],
    );
    return {
      id: so.id as string,
      number: so.number as string,
      status: so.status as 'draft' | 'cancelled',
      customer: {
        id: so.customer_id as string,
        code: so.customer_code as string,
        name: so.customer_name as string,
      },
      shippingAddress: so.shipping_address_id
        ? {
            id: so.shipping_address_id as string,
            label: so.a_label as string | null,
            line1: so.a_line1 as string,
            city: so.a_city as string,
            countryCode: so.a_country as string,
          }
        : null,
      currency: so.currency as string,
      orderDate: so.order_date_text as string,
      requestedDate: so.requested_date_text as string | null,
      customerReference: so.customer_reference as string | null,
      notes: so.notes as string | null,
      totalAmount: so.total_amount as string,
      createdBy: so.created_by_email as string | null,
      createdAt: iso(so.created_at)!,
      updatedAt: iso(so.updated_at)!,
      lines: lines.map((l) => {
        const quantity = l.quantity as number;
        const available = Number(l.available);
        return {
          id: l.id as string,
          lineNo: l.line_no as number,
          productVariantId: l.product_variant_id as string,
          sku: l.sku as string,
          variantName: l.variant_name as string,
          productName: l.product_name as string,
          unitOfMeasure: l.uom as string,
          quantity,
          unitPrice: l.unit_price as string,
          lineTotal: l.line_total as string,
          availableNow: available,
          availability: availabilityFor(quantity, available).status,
        };
      }),
    };
  }
}
