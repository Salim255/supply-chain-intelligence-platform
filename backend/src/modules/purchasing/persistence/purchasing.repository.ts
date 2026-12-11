import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { likePattern, pageOffset, toPage } from '../../../common/pagination/pagination';
import { LOCATION_PATHS_CTE, SqlWhere } from '../../../common/persistence/sql-where';
import { PurchaseOrderListQueryDto, ReceiptListQueryDto } from '../api/purchasing.dto';

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string | null));
/** DATE columns are selected as ::text ('YYYY-MM-DD') so no time-zone conversion can shift the day. */
const date = (v: unknown) => (v ?? null) as string | null;

export interface PurchaseOrderLineView {
  id: string;
  lineNo: number;
  productVariantId: string;
  sku: string;
  variantName: string;
  productName: string;
  unitOfMeasure: string;
  quantityOrdered: number;
  quantityReceived: number;
  quantityRemaining: number;
  unitPrice: string;
  lineTotal: string;
}

export interface ReceiptSummary {
  id: string;
  number: string;
  receivedAt: string;
  totalAmount: string;
  units: number;
  receivedBy: string | null;
}

export interface PurchaseOrderView {
  id: string;
  number: string;
  status: string;
  supplier: { id: string; code: string; name: string };
  warehouse: { id: string; code: string; name: string };
  currency: string;
  orderDate: string;
  expectedDate: string | null;
  notes: string | null;
  totalAmount: string;
  unitsOrdered: number;
  unitsReceived: number;
  createdBy: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: PurchaseOrderLineView[];
  receipts: ReceiptSummary[];
}

export interface GoodsReceiptView {
  id: string;
  number: string;
  operationId: string;
  purchaseOrder: { id: string; number: string; status: string };
  supplier: { id: string; code: string; name: string };
  warehouse: { id: string; code: string; name: string };
  receivedAt: string;
  notes: string | null;
  currency: string;
  totalAmount: string;
  receivedBy: string | null;
  lines: Array<{
    id: string;
    purchaseOrderLineId: string;
    lineNo: number;
    productVariantId: string;
    sku: string;
    variantName: string;
    storageLocationId: string;
    locationPath: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }>;
}

@Injectable()
export class PurchasingRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listOrders(organizationId: string, q: PurchaseOrderListQueryDto) {
    const where = new SqlWhere('po.organization_id = ?', organizationId)
      .andIf(q.status, 'po.status = ?', q.status)
      .andIf(q.supplierId, 'po.supplier_id = ?', q.supplierId)
      .andIf(q.warehouseId, 'po.warehouse_id = ?', q.warehouseId);
    if (q.search) {
      const s = likePattern(q.search);
      where.and('(po.number ILIKE ? OR s.name ILIKE ? OR s.code ILIKE ?)', s, s, s);
    }
    const from = `FROM purchase_orders po
      JOIN suppliers s ON s.id = po.supplier_id
      JOIN warehouses w ON w.id = po.warehouse_id`;
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count ${from} WHERE ${where.sql}`,
      where.params,
    );
    const rows = await this.dataSource.query<Row[]>(
      `SELECT po.id, po.number, po.status, po.currency, po.order_date::text AS order_date,
              po.expected_date::text AS expected_date, po.total_amount,
              po.created_at, s.id AS supplier_id, s.code AS supplier_code, s.name AS supplier_name,
              w.id AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              (SELECT COUNT(*) FROM purchase_order_lines l WHERE l.purchase_order_id = po.id) AS line_count,
              (SELECT COALESCE(SUM(quantity_ordered), 0) FROM purchase_order_lines l WHERE l.purchase_order_id = po.id) AS units_ordered,
              (SELECT COALESCE(SUM(quantity_received), 0) FROM purchase_order_lines l WHERE l.purchase_order_id = po.id) AS units_received
       ${from} WHERE ${where.sql}
       ORDER BY po.created_at ${q.sortDirection === 'asc' ? 'ASC' : 'DESC'}, po.number DESC
       LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      where.params,
    );
    return toPage(
      rows.map((r) => ({
        id: r.id as string,
        number: r.number as string,
        status: r.status as string,
        currency: r.currency as string,
        orderDate: date(r.order_date)!,
        expectedDate: date(r.expected_date),
        totalAmount: r.total_amount as string,
        supplier: {
          id: r.supplier_id as string,
          code: r.supplier_code as string,
          name: r.supplier_name as string,
        },
        warehouse: {
          id: r.warehouse_id as string,
          code: r.warehouse_code as string,
          name: r.warehouse_name as string,
        },
        lineCount: Number(r.line_count),
        unitsOrdered: Number(r.units_ordered),
        unitsReceived: Number(r.units_received),
        createdAt: iso(r.created_at)!,
      })),
      Number(count),
      q,
    );
  }

  async getOrder(
    organizationId: string,
    id: string,
    m: EntityManager = this.dataSource.manager,
  ): Promise<PurchaseOrderView> {
    const [po] = await m.query<Row[]>(
      `SELECT po.*, po.order_date::text AS order_date_text, po.expected_date::text AS expected_date_text,
              s.code AS supplier_code, s.name AS supplier_name,
              w.code AS warehouse_code, w.name AS warehouse_name, u.email AS created_by_email
         FROM purchase_orders po
         JOIN suppliers s ON s.id = po.supplier_id
         JOIN warehouses w ON w.id = po.warehouse_id
         LEFT JOIN users u ON u.id = po.created_by
        WHERE po.organization_id = $1 AND po.id = $2`,
      [organizationId, id],
    );
    if (!po) throw new NotFoundError('Purchase order');
    const lines = await m.query<Row[]>(
      `SELECT l.id, l.line_no, l.product_variant_id, v.sku, v.name AS variant_name, p.name AS product_name,
              uom.code AS uom, l.quantity_ordered, l.quantity_received, l.unit_price, l.line_total
         FROM purchase_order_lines l
         JOIN product_variants v ON v.id = l.product_variant_id
         JOIN products p ON p.id = v.product_id
         JOIN units_of_measure uom ON uom.id = v.unit_of_measure_id
        WHERE l.purchase_order_id = $1
        ORDER BY l.line_no`,
      [id],
    );
    const receipts = await m.query<Row[]>(
      `SELECT gr.id, gr.number, gr.received_at, gr.total_amount, u.email AS received_by,
              (SELECT SUM(quantity) FROM goods_receipt_lines grl WHERE grl.goods_receipt_id = gr.id) AS units
         FROM goods_receipts gr LEFT JOIN users u ON u.id = gr.received_by
        WHERE gr.purchase_order_id = $1
        ORDER BY gr.received_at, gr.number`,
      [id],
    );
    const lineViews: PurchaseOrderLineView[] = lines.map((l) => ({
      id: l.id as string,
      lineNo: l.line_no as number,
      productVariantId: l.product_variant_id as string,
      sku: l.sku as string,
      variantName: l.variant_name as string,
      productName: l.product_name as string,
      unitOfMeasure: l.uom as string,
      quantityOrdered: l.quantity_ordered as number,
      quantityReceived: l.quantity_received as number,
      quantityRemaining: (l.quantity_ordered as number) - (l.quantity_received as number),
      unitPrice: l.unit_price as string,
      lineTotal: l.line_total as string,
    }));
    return {
      id: po.id as string,
      number: po.number as string,
      status: po.status as string,
      supplier: {
        id: po.supplier_id as string,
        code: po.supplier_code as string,
        name: po.supplier_name as string,
      },
      warehouse: {
        id: po.warehouse_id as string,
        code: po.warehouse_code as string,
        name: po.warehouse_name as string,
      },
      currency: po.currency as string,
      orderDate: date(po.order_date_text)!,
      expectedDate: date(po.expected_date_text),
      notes: po.notes as string | null,
      totalAmount: po.total_amount as string,
      unitsOrdered: lineViews.reduce((n, l) => n + l.quantityOrdered, 0),
      unitsReceived: lineViews.reduce((n, l) => n + l.quantityReceived, 0),
      createdBy: po.created_by_email as string | null,
      confirmedAt: iso(po.confirmed_at),
      cancelledAt: iso(po.cancelled_at),
      createdAt: iso(po.created_at)!,
      updatedAt: iso(po.updated_at)!,
      lines: lineViews,
      receipts: receipts.map((r) => ({
        id: r.id as string,
        number: r.number as string,
        receivedAt: iso(r.received_at)!,
        totalAmount: r.total_amount as string,
        units: Number(r.units),
        receivedBy: r.received_by as string | null,
      })),
    };
  }

  async listReceipts(organizationId: string, q: ReceiptListQueryDto) {
    const where = new SqlWhere('gr.organization_id = ?', organizationId)
      .andIf(q.purchaseOrderId, 'gr.purchase_order_id = ?', q.purchaseOrderId)
      .andIf(q.warehouseId, 'gr.warehouse_id = ?', q.warehouseId);
    if (q.search) {
      const s = likePattern(q.search);
      where.and('(gr.number ILIKE ? OR po.number ILIKE ? OR s.name ILIKE ?)', s, s, s);
    }
    const from = `FROM goods_receipts gr
      JOIN purchase_orders po ON po.id = gr.purchase_order_id
      JOIN suppliers s ON s.id = po.supplier_id
      JOIN warehouses w ON w.id = gr.warehouse_id
      LEFT JOIN users u ON u.id = gr.received_by`;
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count ${from} WHERE ${where.sql}`,
      where.params,
    );
    const rows = await this.dataSource.query<Row[]>(
      `SELECT gr.id, gr.number, gr.received_at, gr.total_amount, gr.currency, u.email AS received_by,
              po.id AS po_id, po.number AS po_number, s.name AS supplier_name, w.code AS warehouse_code,
              (SELECT SUM(quantity) FROM goods_receipt_lines grl WHERE grl.goods_receipt_id = gr.id) AS units,
              (SELECT COUNT(*) FROM goods_receipt_lines grl WHERE grl.goods_receipt_id = gr.id) AS line_count
       ${from} WHERE ${where.sql}
       ORDER BY gr.received_at ${q.sortDirection === 'asc' ? 'ASC' : 'DESC'}, gr.number DESC
       LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      where.params,
    );
    return toPage(
      rows.map((r) => ({
        id: r.id as string,
        number: r.number as string,
        receivedAt: iso(r.received_at)!,
        totalAmount: r.total_amount as string,
        currency: r.currency as string,
        receivedBy: r.received_by as string | null,
        purchaseOrder: { id: r.po_id as string, number: r.po_number as string },
        supplierName: r.supplier_name as string,
        warehouseCode: r.warehouse_code as string,
        units: Number(r.units),
        lineCount: Number(r.line_count),
      })),
      Number(count),
      q,
    );
  }

  async getReceipt(
    organizationId: string,
    id: string,
    m: EntityManager = this.dataSource.manager,
  ): Promise<GoodsReceiptView> {
    const [gr] = await m.query<Row[]>(
      `SELECT gr.*, po.number AS po_number, po.status AS po_status, s.id AS supplier_id, s.code AS supplier_code,
              s.name AS supplier_name, w.code AS warehouse_code, w.name AS warehouse_name, u.email AS received_by_email
         FROM goods_receipts gr
         JOIN purchase_orders po ON po.id = gr.purchase_order_id
         JOIN suppliers s ON s.id = po.supplier_id
         JOIN warehouses w ON w.id = gr.warehouse_id
         LEFT JOIN users u ON u.id = gr.received_by
        WHERE gr.organization_id = $1 AND gr.id = $2`,
      [organizationId, id],
    );
    if (!gr) throw new NotFoundError('Goods receipt');
    const lines = await m.query<Row[]>(
      `WITH RECURSIVE ${LOCATION_PATHS_CTE}
       SELECT grl.id, grl.purchase_order_line_id, pol.line_no, grl.product_variant_id, v.sku, v.name AS variant_name,
              grl.storage_location_id, lp.path, grl.quantity, grl.unit_price, grl.line_total
         FROM goods_receipt_lines grl
         JOIN purchase_order_lines pol ON pol.id = grl.purchase_order_line_id
         JOIN product_variants v ON v.id = grl.product_variant_id
         JOIN location_paths lp ON lp.id = grl.storage_location_id
        WHERE grl.goods_receipt_id = $2
        ORDER BY pol.line_no`,
      [organizationId, id],
    );
    return {
      id: gr.id as string,
      number: gr.number as string,
      operationId: gr.operation_id as string,
      purchaseOrder: {
        id: gr.purchase_order_id as string,
        number: gr.po_number as string,
        status: gr.po_status as string,
      },
      supplier: {
        id: gr.supplier_id as string,
        code: gr.supplier_code as string,
        name: gr.supplier_name as string,
      },
      warehouse: {
        id: gr.warehouse_id as string,
        code: gr.warehouse_code as string,
        name: gr.warehouse_name as string,
      },
      receivedAt: iso(gr.received_at)!,
      notes: gr.notes as string | null,
      currency: gr.currency as string,
      totalAmount: gr.total_amount as string,
      receivedBy: gr.received_by_email as string | null,
      lines: lines.map((l) => ({
        id: l.id as string,
        purchaseOrderLineId: l.purchase_order_line_id as string,
        lineNo: l.line_no as number,
        productVariantId: l.product_variant_id as string,
        sku: l.sku as string,
        variantName: l.variant_name as string,
        storageLocationId: l.storage_location_id as string,
        locationPath: l.path as string,
        quantity: l.quantity as number,
        unitPrice: l.unit_price as string,
        lineTotal: l.line_total as string,
      })),
    };
  }
}
