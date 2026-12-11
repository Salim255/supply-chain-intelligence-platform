import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { normalizeMoney } from '../../common/money/money';
import { LOCATION_PATHS_CTE } from '../../common/persistence/sql-where';

export interface MoneyByCurrency {
  currency: string;
  amount: string;
}

const money = (rows: Array<{ currency: string; amount: string }>): MoneyByCurrency[] =>
  rows.map((r) => ({ currency: r.currency, amount: normalizeMoney(r.amount) }));

/** Read-only aggregate queries for the operations dashboard. */
@Injectable()
export class DashboardRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private one<T>(sql: string, params: unknown[]): Promise<T> {
    return this.dataSource.query<T[]>(sql, params).then((r) => r[0]);
  }

  async catalog(org: string) {
    const r = await this.one<{ products: string; skus: string; suppliers: string; warehouses: string }>(
      `SELECT
         (SELECT COUNT(*) FROM products WHERE organization_id = $1 AND status = 'active') AS products,
         (SELECT COUNT(*) FROM product_variants WHERE organization_id = $1 AND status = 'active') AS skus,
         (SELECT COUNT(*) FROM suppliers WHERE organization_id = $1 AND status = 'active') AS suppliers,
         (SELECT COUNT(*) FROM warehouses WHERE organization_id = $1 AND status = 'active') AS warehouses`,
      [org],
    );
    return {
      activeProducts: Number(r.products),
      activeSkus: Number(r.skus),
      activeSuppliers: Number(r.suppliers),
      activeWarehouses: Number(r.warehouses),
    };
  }

  async inventory(org: string) {
    const totals = await this.one<{
      units: string;
      available: string;
      skus_in_stock: string;
      skus_out: string;
    }>(
      `SELECT
         (SELECT COALESCE(SUM(on_hand), 0) FROM inventory_balances WHERE organization_id = $1) AS units,
         (SELECT COALESCE(SUM(on_hand - reserved - blocked), 0) FROM inventory_balances WHERE organization_id = $1) AS available,
         (SELECT COUNT(DISTINCT product_variant_id) FROM inventory_balances WHERE organization_id = $1 AND on_hand > 0) AS skus_in_stock,
         (SELECT COUNT(*) FROM product_variants v WHERE v.organization_id = $1 AND v.status = 'active'
             AND NOT EXISTS (SELECT 1 FROM inventory_balances b WHERE b.product_variant_id = v.id AND b.on_hand > 0)) AS skus_out`,
      [org],
    );

    const byWarehouse = await this.dataSource.query<
      Array<{ id: string; code: string; name: string; units: string; skus: string }>
    >(
      `SELECT w.id, w.code, w.name, COALESCE(SUM(b.on_hand), 0) AS units,
              COUNT(DISTINCT b.product_variant_id) FILTER (WHERE b.on_hand > 0) AS skus
         FROM warehouses w LEFT JOIN inventory_balances b ON b.warehouse_id = w.id
        WHERE w.organization_id = $1 AND w.status = 'active'
        GROUP BY w.id ORDER BY units DESC, w.code`,
      [org],
    );

    // Inbound and outbound units per UTC day over the last 30 days (days without movements included).
    const daily = await this.dataSource.query<Array<{ day: string; inbound: string; outbound: string }>>(
      `WITH days AS (
         SELECT generate_series((now() AT TIME ZONE 'UTC')::date - 29, (now() AT TIME ZONE 'UTC')::date, interval '1 day')::date AS day
       )
       SELECT d.day::text AS day,
              COALESCE(SUM(sm.quantity) FILTER (WHERE sm.quantity > 0), 0) AS inbound,
              COALESCE(-SUM(sm.quantity) FILTER (WHERE sm.quantity < 0), 0) AS outbound
         FROM days d
         LEFT JOIN stock_movements sm
           ON sm.organization_id = $1 AND (sm.occurred_at AT TIME ZONE 'UTC')::date = d.day
        GROUP BY d.day ORDER BY d.day`,
      [org],
    );

    // Valuation at last purchase price: on-hand × unit price of the SKU's most recent goods receipt line.
    const valuation = await this.dataSource.query<
      Array<{ currency: string | null; amount: string; units: string }>
    >(
      `WITH last_price AS (
         SELECT DISTINCT ON (grl.product_variant_id) grl.product_variant_id, grl.unit_price, gr.currency
           FROM goods_receipt_lines grl JOIN goods_receipts gr ON gr.id = grl.goods_receipt_id
          WHERE grl.organization_id = $1
          ORDER BY grl.product_variant_id, gr.received_at DESC, gr.number DESC
       ), stock AS (
         SELECT product_variant_id, SUM(on_hand) AS on_hand FROM inventory_balances
          WHERE organization_id = $1 GROUP BY product_variant_id HAVING SUM(on_hand) > 0
       )
       SELECT lp.currency, COALESCE(SUM(s.on_hand * lp.unit_price), 0) AS amount, SUM(s.on_hand) AS units
         FROM stock s LEFT JOIN last_price lp ON lp.product_variant_id = s.product_variant_id
        GROUP BY lp.currency ORDER BY lp.currency NULLS LAST`,
      [org],
    );

    const recent = await this.dataSource.query<Array<Record<string, unknown>>>(
      `WITH RECURSIVE ${LOCATION_PATHS_CTE}
       SELECT sm.id, sm.movement_type, sm.quantity, sm.balance_after, sm.occurred_at, v.sku, w.code AS warehouse_code, lp.path
         FROM stock_movements sm
         JOIN product_variants v ON v.id = sm.product_variant_id
         JOIN warehouses w ON w.id = sm.warehouse_id
         JOIN location_paths lp ON lp.id = sm.storage_location_id
        WHERE sm.organization_id = $1
        ORDER BY sm.id DESC LIMIT 8`,
      [org],
    );

    return {
      unitsOnHand: Number(totals.units),
      unitsAvailable: Number(totals.available),
      skusInStock: Number(totals.skus_in_stock),
      skusOutOfStock: Number(totals.skus_out),
      stockValue: {
        method: 'last_purchase_price' as const,
        amounts: money(
          valuation.filter((v) => v.currency !== null) as Array<{ currency: string; amount: string }>,
        ),
        unvaluedUnits: Number(valuation.find((v) => v.currency === null)?.units ?? 0),
      },
      stockByWarehouse: byWarehouse.map((w) => ({
        id: w.id,
        code: w.code,
        name: w.name,
        units: Number(w.units),
        skus: Number(w.skus),
      })),
      movementsLast30Days: daily.map((d) => ({
        date: d.day,
        inbound: Number(d.inbound),
        outbound: Number(d.outbound),
      })),
      recentMovements: recent.map((r) => ({
        id: String(r.id),
        movementType: r.movement_type as string,
        sku: r.sku as string,
        location: `${r.warehouse_code as string} / ${r.path as string}`,
        quantity: r.quantity as number,
        balanceAfter: r.balance_after as number,
        occurredAt: (r.occurred_at as Date).toISOString(),
      })),
    };
  }

  async purchasing(org: string) {
    const byStatus = await this.dataSource.query<Array<{ status: string; count: string }>>(
      `SELECT status, COUNT(*) AS count FROM purchase_orders WHERE organization_id = $1 GROUP BY status`,
      [org],
    );
    // Value still to be received on confirmed / partially received orders.
    const outstanding = await this.dataSource.query<Array<{ currency: string; amount: string }>>(
      `SELECT po.currency, SUM((l.quantity_ordered - l.quantity_received) * l.unit_price) AS amount
         FROM purchase_orders po JOIN purchase_order_lines l ON l.purchase_order_id = po.id
        WHERE po.organization_id = $1 AND po.status IN ('confirmed', 'partially_received')
        GROUP BY po.currency ORDER BY po.currency`,
      [org],
    );
    const overdue = await this.one<{ count: string }>(
      `SELECT COUNT(*) AS count FROM purchase_orders
        WHERE organization_id = $1 AND status IN ('confirmed', 'partially_received')
          AND expected_date < (now() AT TIME ZONE 'UTC')::date`,
      [org],
    );
    const statuses = ['draft', 'confirmed', 'partially_received', 'received', 'cancelled'];
    const count = (s: string) => Number(byStatus.find((b) => b.status === s)?.count ?? 0);
    return {
      ordersByStatus: statuses.map((s) => ({ status: s, count: count(s) })),
      openOrders: count('confirmed') + count('partially_received'),
      overdueOrders: Number(overdue.count),
      outstandingValue: money(outstanding),
    };
  }

  async sales(org: string) {
    const r = await this.one<{ drafts: string; customers: string }>(
      `SELECT
         (SELECT COUNT(*) FROM sales_orders WHERE organization_id = $1 AND status = 'draft') AS drafts,
         (SELECT COUNT(*) FROM customers WHERE organization_id = $1 AND status = 'active') AS customers`,
      [org],
    );
    const value = await this.dataSource.query<Array<{ currency: string; amount: string }>>(
      `SELECT currency, SUM(total_amount) AS amount FROM sales_orders
        WHERE organization_id = $1 AND status = 'draft' GROUP BY currency ORDER BY currency`,
      [org],
    );
    return { draftOrders: Number(r.drafts), activeCustomers: Number(r.customers), draftValue: money(value) };
  }
}
