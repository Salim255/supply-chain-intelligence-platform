import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { likePattern, Page, pageOffset, toPage } from '../../../common/pagination/pagination';
import { ProductListQueryDto, VariantListQueryDto } from '../api/product.dto';

export interface VariantView {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  name: string;
  unitOfMeasure: { id: string; code: string; name: string };
  barcode: string | null;
  attributes: Record<string, string>;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface ProductListItem {
  id: string;
  name: string;
  brand: string | null;
  status: 'active' | 'archived';
  category: { id: string; name: string } | null;
  variantCount: number;
  skus: string[];
  updatedAt: string;
}

export interface ProductDetail extends Omit<ProductListItem, 'skus' | 'variantCount'> {
  description: string | null;
  createdAt: string;
  variants: VariantView[];
}

export interface SupplierOffer {
  id: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierSku: string | null;
  purchasePrice: string;
  currency: string;
  leadTimeDays: number;
  minOrderQuantity: number;
  isPreferred: boolean;
  status: string;
}

interface VariantRow {
  id: string;
  product_id: string;
  product_name: string;
  sku: string;
  name: string;
  uom_id: string;
  uom_code: string;
  uom_name: string;
  barcode: string | null;
  attributes: Record<string, string>;
  status: 'active' | 'archived';
  created_at: Date;
  updated_at: Date;
}

const VARIANT_SELECT = `
  SELECT v.id, v.product_id, p.name AS product_name, v.sku, v.name, u.id AS uom_id, u.code AS uom_code,
         u.name AS uom_name, v.barcode, v.attributes, v.status, v.created_at, v.updated_at
    FROM product_variants v
    JOIN products p ON p.id = v.product_id
    JOIN units_of_measure u ON u.id = v.unit_of_measure_id`;

function toVariantView(r: VariantRow): VariantView {
  return {
    id: r.id,
    productId: r.product_id,
    productName: r.product_name,
    sku: r.sku,
    name: r.name,
    unitOfMeasure: { id: r.uom_id, code: r.uom_code, name: r.uom_name },
    barcode: r.barcode,
    attributes: r.attributes,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

/** Read models for the product catalog. Every query is scoped by organization. */
@Injectable()
export class ProductsRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listProducts(organizationId: string, q: ProductListQueryDto): Promise<Page<ProductListItem>> {
    const params: unknown[] = [organizationId];
    let where = 'p.organization_id = $1';
    if (q.status) {
      params.push(q.status);
      where += ` AND p.status = $${params.length}`;
    }
    if (q.categoryId) {
      params.push(q.categoryId);
      where += ` AND p.category_id = $${params.length}`;
    }
    if (q.search) {
      params.push(likePattern(q.search));
      const i = params.length;
      where += ` AND (p.name ILIKE $${i} OR p.brand ILIKE $${i}
                 OR EXISTS (SELECT 1 FROM product_variants sv WHERE sv.product_id = p.id
                             AND (sv.sku ILIKE $${i} OR sv.name ILIKE $${i})))`;
    }
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM products p WHERE ${where}`,
      params,
    );
    const rows = await this.dataSource.query<
      Array<{
        id: string;
        name: string;
        brand: string | null;
        status: 'active' | 'archived';
        category_id: string | null;
        category_name: string | null;
        variant_count: string;
        skus: string[] | null;
        updated_at: Date;
      }>
    >(
      `SELECT p.id, p.name, p.brand, p.status, c.id AS category_id, c.name AS category_name,
              (SELECT COUNT(*) FROM product_variants v WHERE v.product_id = p.id) AS variant_count,
              (SELECT array_agg(v.sku ORDER BY v.sku) FROM (SELECT sku FROM product_variants
                 WHERE product_id = p.id ORDER BY sku LIMIT 5) v) AS skus,
              p.updated_at
         FROM products p
         LEFT JOIN product_categories c ON c.id = p.category_id
        WHERE ${where}
        ORDER BY lower(p.name) ${q.sortDirection === 'desc' ? 'DESC' : 'ASC'}, p.id
        LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      params,
    );
    return toPage(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        brand: r.brand,
        status: r.status,
        category: r.category_id ? { id: r.category_id, name: r.category_name! } : null,
        variantCount: Number(r.variant_count),
        skus: r.skus ?? [],
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      Number(count),
      q,
    );
  }

  async getProduct(
    organizationId: string,
    id: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ProductDetail> {
    const [p] = await manager.query<
      Array<{
        id: string;
        name: string;
        brand: string | null;
        description: string | null;
        status: 'active' | 'archived';
        category_id: string | null;
        category_name: string | null;
        created_at: Date;
        updated_at: Date;
      }>
    >(
      `SELECT p.id, p.name, p.brand, p.description, p.status, c.id AS category_id, c.name AS category_name,
              p.created_at, p.updated_at
         FROM products p LEFT JOIN product_categories c ON c.id = p.category_id
        WHERE p.organization_id = $1 AND p.id = $2`,
      [organizationId, id],
    );
    if (!p) throw new NotFoundError('Product');
    const variants = await manager.query<VariantRow[]>(
      `${VARIANT_SELECT} WHERE v.organization_id = $1 AND v.product_id = $2 ORDER BY v.sku`,
      [organizationId, id],
    );
    return {
      id: p.id,
      name: p.name,
      brand: p.brand,
      description: p.description,
      status: p.status,
      category: p.category_id ? { id: p.category_id, name: p.category_name! } : null,
      createdAt: new Date(p.created_at).toISOString(),
      updatedAt: new Date(p.updated_at).toISOString(),
      variants: variants.map(toVariantView),
    };
  }

  async listVariants(organizationId: string, q: VariantListQueryDto): Promise<Page<VariantView>> {
    const params: unknown[] = [organizationId];
    let where = 'v.organization_id = $1';
    if (q.status) {
      params.push(q.status);
      where += ` AND v.status = $${params.length}`;
    }
    if (q.productId) {
      params.push(q.productId);
      where += ` AND v.product_id = $${params.length}`;
    }
    if (q.supplierId) {
      params.push(q.supplierId);
      where += ` AND EXISTS (SELECT 1 FROM supplier_products sp WHERE sp.product_variant_id = v.id
                  AND sp.supplier_id = $${params.length} AND sp.status = 'active')`;
    }
    if (q.search) {
      params.push(likePattern(q.search));
      where += ` AND (v.sku ILIKE $${params.length} OR v.name ILIKE $${params.length} OR p.name ILIKE $${params.length})`;
    }
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM product_variants v JOIN products p ON p.id = v.product_id WHERE ${where}`,
      params,
    );
    const rows = await this.dataSource.query<VariantRow[]>(
      `${VARIANT_SELECT} WHERE ${where} ORDER BY v.sku LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      params,
    );
    return toPage(rows.map(toVariantView), Number(count), q);
  }

  async getVariant(
    organizationId: string,
    id: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<VariantView & { suppliers: SupplierOffer[] }> {
    const [row] = await manager.query<VariantRow[]>(
      `${VARIANT_SELECT} WHERE v.organization_id = $1 AND v.id = $2`,
      [organizationId, id],
    );
    if (!row) throw new NotFoundError('SKU');
    const suppliers = await manager.query<
      Array<{
        id: string;
        supplier_id: string;
        supplier_code: string;
        supplier_name: string;
        supplier_sku: string | null;
        purchase_price: string;
        currency: string;
        lead_time_days: number;
        min_order_quantity: number;
        is_preferred: boolean;
        status: string;
      }>
    >(
      `SELECT sp.id, s.id AS supplier_id, s.code AS supplier_code, s.name AS supplier_name, sp.supplier_sku,
              sp.purchase_price, sp.currency, sp.lead_time_days, sp.min_order_quantity, sp.is_preferred, sp.status
         FROM supplier_products sp JOIN suppliers s ON s.id = sp.supplier_id
        WHERE sp.organization_id = $1 AND sp.product_variant_id = $2
        ORDER BY sp.is_preferred DESC, sp.purchase_price ASC`,
      [organizationId, id],
    );
    return {
      ...toVariantView(row),
      suppliers: suppliers.map((s) => ({
        id: s.id,
        supplierId: s.supplier_id,
        supplierCode: s.supplier_code,
        supplierName: s.supplier_name,
        supplierSku: s.supplier_sku,
        purchasePrice: s.purchase_price,
        currency: s.currency,
        leadTimeDays: s.lead_time_days,
        minOrderQuantity: s.min_order_quantity,
        isPreferred: s.is_preferred,
        status: s.status,
      })),
    };
  }

  async listCategories(organizationId: string) {
    const rows = await this.dataSource.query<
      Array<{ id: string; name: string; description: string | null; product_count: string }>
    >(
      `SELECT c.id, c.name, c.description,
              (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
         FROM product_categories c WHERE c.organization_id = $1 ORDER BY lower(c.name)`,
      [organizationId],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      productCount: Number(r.product_count),
    }));
  }

  async listUnits(organizationId: string) {
    return this.dataSource.query<Array<{ id: string; code: string; name: string }>>(
      `SELECT id, code, name FROM units_of_measure WHERE organization_id = $1 ORDER BY code`,
      [organizationId],
    );
  }
}
