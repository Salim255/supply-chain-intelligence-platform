import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { likePattern, Page, pageOffset, toPage } from '../../../common/pagination/pagination';
import { SupplierListQueryDto } from '../api/supplier.dto';
import { SupplierEntity } from './supplier.entities';

export interface SupplierListItem {
  id: string;
  code: string;
  name: string;
  status: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  countryCode: string | null;
  currency: string;
  productCount: number;
  primaryContact: string | null;
}

/** Read models for suppliers, scoped by organization. */
@Injectable()
export class SuppliersRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(organizationId: string, q: SupplierListQueryDto): Promise<Page<SupplierListItem>> {
    const params: unknown[] = [organizationId];
    let where = 's.organization_id = $1';
    if (q.status) {
      params.push(q.status);
      where += ` AND s.status = $${params.length}`;
    }
    if (q.search) {
      params.push(likePattern(q.search));
      where += ` AND (s.code ILIKE $${params.length} OR s.name ILIKE $${params.length} OR s.email ILIKE $${params.length})`;
    }
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM suppliers s WHERE ${where}`,
      params,
    );
    const rows = await this.dataSource.query<
      Array<{
        id: string;
        code: string;
        name: string;
        status: string;
        email: string | null;
        phone: string | null;
        city: string | null;
        country_code: string | null;
        currency: string;
        product_count: string;
        primary_contact: string | null;
      }>
    >(
      `SELECT s.id, s.code, s.name, s.status, s.email, s.phone, s.city, s.country_code, s.currency,
              (SELECT COUNT(*) FROM supplier_products sp WHERE sp.supplier_id = s.id AND sp.status = 'active') AS product_count,
              (SELECT c.name FROM supplier_contacts c WHERE c.supplier_id = s.id ORDER BY c.is_primary DESC, c.created_at LIMIT 1) AS primary_contact
         FROM suppliers s WHERE ${where}
        ORDER BY lower(s.name) ${q.sortDirection === 'desc' ? 'DESC' : 'ASC'}, s.id
        LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      params,
    );
    return toPage(
      rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        status: r.status,
        email: r.email,
        phone: r.phone,
        city: r.city,
        countryCode: r.country_code,
        currency: r.currency,
        productCount: Number(r.product_count),
        primaryContact: r.primary_contact,
      })),
      Number(count),
      q,
    );
  }

  async get(organizationId: string, id: string, manager: EntityManager = this.dataSource.manager) {
    const supplier = await manager.findOne(SupplierEntity, { where: { id, organizationId } });
    if (!supplier) throw new NotFoundError('Supplier');
    const contacts = await manager.query<
      Array<{
        id: string;
        name: string;
        role_title: string | null;
        email: string | null;
        phone: string | null;
        is_primary: boolean;
      }>
    >(
      `SELECT id, name, role_title, email, phone, is_primary FROM supplier_contacts
        WHERE organization_id = $1 AND supplier_id = $2 ORDER BY is_primary DESC, created_at`,
      [organizationId, id],
    );
    const products = await manager.query<
      Array<{
        id: string;
        product_variant_id: string;
        sku: string;
        variant_name: string;
        product_name: string;
        uom_code: string;
        supplier_sku: string | null;
        purchase_price: string;
        currency: string;
        lead_time_days: number;
        min_order_quantity: number;
        is_preferred: boolean;
        status: string;
      }>
    >(
      `SELECT sp.id, sp.product_variant_id, v.sku, v.name AS variant_name, p.name AS product_name, u.code AS uom_code,
              sp.supplier_sku, sp.purchase_price, sp.currency, sp.lead_time_days, sp.min_order_quantity,
              sp.is_preferred, sp.status
         FROM supplier_products sp
         JOIN product_variants v ON v.id = sp.product_variant_id
         JOIN products p ON p.id = v.product_id
         JOIN units_of_measure u ON u.id = v.unit_of_measure_id
        WHERE sp.organization_id = $1 AND sp.supplier_id = $2
        ORDER BY v.sku`,
      [organizationId, id],
    );
    return {
      id: supplier.id,
      code: supplier.code,
      name: supplier.name,
      status: supplier.status,
      email: supplier.email,
      phone: supplier.phone,
      website: supplier.website,
      addressLine1: supplier.addressLine1,
      city: supplier.city,
      countryCode: supplier.countryCode,
      currency: supplier.currency,
      paymentTermsDays: supplier.paymentTermsDays,
      notes: supplier.notes,
      createdAt: supplier.createdAt.toISOString(),
      updatedAt: supplier.updatedAt.toISOString(),
      contacts: contacts.map((c) => ({
        id: c.id,
        name: c.name,
        roleTitle: c.role_title,
        email: c.email,
        phone: c.phone,
        isPrimary: c.is_primary,
      })),
      products: products.map((p) => ({
        id: p.id,
        productVariantId: p.product_variant_id,
        sku: p.sku,
        variantName: p.variant_name,
        productName: p.product_name,
        unitOfMeasure: p.uom_code,
        supplierSku: p.supplier_sku,
        purchasePrice: p.purchase_price,
        currency: p.currency,
        leadTimeDays: p.lead_time_days,
        minOrderQuantity: p.min_order_quantity,
        isPreferred: p.is_preferred,
        status: p.status,
      })),
    };
  }
}
