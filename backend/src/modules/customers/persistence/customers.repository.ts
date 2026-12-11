import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { likePattern, pageOffset, toPage } from '../../../common/pagination/pagination';
import { SqlWhere } from '../../../common/persistence/sql-where';
import { CustomerListQueryDto } from '../api/customer.dto';

type Row = Record<string, unknown>;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : (v as string));

export interface CustomerAddressView {
  id: string;
  addressType: 'billing' | 'shipping';
  label: string | null;
  line1: string;
  line2: string | null;
  postalCode: string | null;
  city: string;
  countryCode: string;
  isDefault: boolean;
}

export interface CustomerView {
  id: string;
  code: string;
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  currency: string;
  paymentTermsDays: number;
  notes: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  addresses: CustomerAddressView[];
  draftOrders: number;
}

@Injectable()
export class CustomersRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(organizationId: string, q: CustomerListQueryDto) {
    const where = new SqlWhere('c.organization_id = ?', organizationId).andIf(
      q.status,
      'c.status = ?',
      q.status,
    );
    if (q.search) {
      const s = likePattern(q.search);
      where.and('(c.code ILIKE ? OR c.name ILIKE ? OR c.email ILIKE ?)', s, s, s);
    }
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM customers c WHERE ${where.sql}`,
      where.params,
    );
    const rows = await this.dataSource.query<Row[]>(
      `SELECT c.id, c.code, c.name, c.email, c.phone, c.currency, c.status,
              a.city, a.country_code,
              (SELECT COUNT(*) FROM sales_orders so WHERE so.customer_id = c.id AND so.status = 'draft') AS draft_orders
         FROM customers c
         LEFT JOIN LATERAL (
           SELECT city, country_code FROM customer_addresses ca
            WHERE ca.customer_id = c.id ORDER BY ca.is_default DESC, ca.address_type, ca.created_at LIMIT 1
         ) a ON true
        WHERE ${where.sql}
        ORDER BY c.code ${q.sortDirection === 'desc' ? 'DESC' : 'ASC'}
        LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      where.params,
    );
    return toPage(
      rows.map((r) => ({
        id: r.id as string,
        code: r.code as string,
        name: r.name as string,
        email: r.email as string | null,
        phone: r.phone as string | null,
        currency: r.currency as string,
        status: r.status as string,
        city: r.city as string | null,
        countryCode: r.country_code as string | null,
        draftOrders: Number(r.draft_orders),
      })),
      Number(count),
      q,
    );
  }

  async get(
    organizationId: string,
    id: string,
    m: EntityManager = this.dataSource.manager,
  ): Promise<CustomerView> {
    const [c] = await m.query<Row[]>(
      `SELECT c.*, (SELECT COUNT(*) FROM sales_orders so WHERE so.customer_id = c.id AND so.status = 'draft') AS draft_orders
         FROM customers c WHERE c.organization_id = $1 AND c.id = $2`,
      [organizationId, id],
    );
    if (!c) throw new NotFoundError('Customer');
    const addresses = await m.query<Row[]>(
      `SELECT * FROM customer_addresses WHERE customer_id = $1 ORDER BY address_type, is_default DESC, created_at`,
      [id],
    );
    return {
      id: c.id as string,
      code: c.code as string,
      name: c.name as string,
      email: c.email as string | null,
      phone: c.phone as string | null,
      taxId: c.tax_id as string | null,
      currency: c.currency as string,
      paymentTermsDays: c.payment_terms_days as number,
      notes: c.notes as string | null,
      status: c.status as string,
      createdAt: iso(c.created_at),
      updatedAt: iso(c.updated_at),
      draftOrders: Number(c.draft_orders),
      addresses: addresses.map((a) => ({
        id: a.id as string,
        addressType: a.address_type as 'billing' | 'shipping',
        label: a.label as string | null,
        line1: a.line1 as string,
        line2: a.line2 as string | null,
        postalCode: a.postal_code as string | null,
        city: a.city as string,
        countryCode: a.country_code as string,
        isDefault: a.is_default as boolean,
      })),
    };
  }
}
