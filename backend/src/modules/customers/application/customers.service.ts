import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type { TenantContext } from '../../../common/auth/request-context';
import {
  normalizeCode,
  normalizeCountry,
  normalizeCurrency,
  optionalText,
} from '../../../common/domain/codes';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { returningRows } from '../../../common/persistence/query-result';
import { AuditService } from '../../audit/audit.service';
import { CreateCustomerDto, CustomerAddressDto, UpdateCustomerDto } from '../api/customer.dto';
import { CustomersRepository, CustomerView } from '../persistence/customers.repository';

@Injectable()
export class CustomersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly repository: CustomersRepository,
    private readonly audit: AuditService,
  ) {}

  private record(m: EntityManager, ctx: TenantContext, action: string, id: string, summary: string) {
    return this.audit.record(
      {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action,
        entityType: 'customer',
        entityId: id,
        summary,
        ip: ctx.ip,
      },
      m,
    );
  }

  private async lock(m: EntityManager, ctx: TenantContext, id: string): Promise<{ code: string }> {
    const [c] = await m.query<Array<{ code: string }>>(
      `SELECT code FROM customers WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
      [ctx.organizationId, id],
    );
    if (!c) throw new NotFoundError('Customer');
    return c;
  }

  create(ctx: TenantContext, dto: CreateCustomerDto): Promise<CustomerView> {
    const code = normalizeCode(dto.code, 'Customer code');
    return this.dataSource.transaction(async (m) => {
      const [row] = await m.query<Array<{ id: string }>>(
        `INSERT INTO customers (organization_id, code, name, email, phone, tax_id, currency, payment_terms_days, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [
          ctx.organizationId,
          code,
          dto.name.trim(),
          optionalText(dto.email)?.toLowerCase() ?? null,
          optionalText(dto.phone),
          optionalText(dto.taxId),
          normalizeCurrency(dto.currency),
          dto.paymentTermsDays ?? 30,
          optionalText(dto.notes),
          ctx.userId,
        ],
      );
      await this.record(m, ctx, 'customer.created', row.id, `${code} ${dto.name.trim()}`);
      return this.repository.get(ctx.organizationId, row.id, m);
    });
  }

  update(ctx: TenantContext, id: string, dto: UpdateCustomerDto): Promise<CustomerView> {
    return this.dataSource.transaction(async (m) => {
      const c = await this.lock(m, ctx, id);
      const sets: string[] = [];
      const params: unknown[] = [id];
      const set = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (dto.code !== undefined) set('code', normalizeCode(dto.code, 'Customer code'));
      if (dto.name !== undefined) set('name', dto.name.trim());
      if (dto.email !== undefined) set('email', optionalText(dto.email)?.toLowerCase() ?? null);
      if (dto.phone !== undefined) set('phone', optionalText(dto.phone));
      if (dto.taxId !== undefined) set('tax_id', optionalText(dto.taxId));
      if (dto.currency !== undefined) set('currency', normalizeCurrency(dto.currency));
      if (dto.paymentTermsDays !== undefined) set('payment_terms_days', dto.paymentTermsDays);
      if (dto.notes !== undefined) set('notes', optionalText(dto.notes));
      if (sets.length) {
        await m.query(`UPDATE customers SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
        await this.record(m, ctx, 'customer.updated', id, c.code);
      }
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  setStatus(ctx: TenantContext, id: string, status: string): Promise<CustomerView> {
    return this.dataSource.transaction(async (m) => {
      const c = await this.lock(m, ctx, id);
      await m.query(`UPDATE customers SET status = $2, updated_at = now() WHERE id = $1`, [id, status]);
      await this.record(m, ctx, `customer.status_${status}`, id, c.code);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  /** A new default address replaces the previous default of the same type. */
  private async clearDefault(m: EntityManager, customerId: string, type: string, exceptId?: string) {
    await m.query(
      `UPDATE customer_addresses SET is_default = false
        WHERE customer_id = $1 AND address_type = $2 AND is_default AND ($3::uuid IS NULL OR id <> $3)`,
      [customerId, type, exceptId ?? null],
    );
  }

  addAddress(ctx: TenantContext, id: string, dto: CustomerAddressDto): Promise<CustomerView> {
    return this.dataSource.transaction(async (m) => {
      const c = await this.lock(m, ctx, id);
      const [{ existing }] = await m.query<Array<{ existing: string }>>(
        `SELECT COUNT(*) AS existing FROM customer_addresses WHERE customer_id = $1 AND address_type = $2`,
        [id, dto.addressType],
      );
      // The first address of a type becomes its default.
      const isDefault = dto.isDefault ?? Number(existing) === 0;
      if (isDefault) await this.clearDefault(m, id, dto.addressType);
      await m.query(
        `INSERT INTO customer_addresses
           (organization_id, customer_id, address_type, label, line1, line2, postal_code, city, country_code, is_default)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          ctx.organizationId,
          id,
          dto.addressType,
          optionalText(dto.label),
          dto.line1.trim(),
          optionalText(dto.line2),
          optionalText(dto.postalCode),
          dto.city.trim(),
          normalizeCountry(dto.countryCode),
          isDefault,
        ],
      );
      await this.record(m, ctx, 'customer.address_added', id, `${c.code} ${dto.addressType} address`);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  updateAddress(
    ctx: TenantContext,
    id: string,
    addressId: string,
    dto: CustomerAddressDto,
  ): Promise<CustomerView> {
    return this.dataSource.transaction(async (m) => {
      const c = await this.lock(m, ctx, id);
      if (dto.isDefault) await this.clearDefault(m, id, dto.addressType, addressId);
      const updated = returningRows(
        await m.query(
          `UPDATE customer_addresses SET address_type = $3, label = $4, line1 = $5, line2 = $6, postal_code = $7,
                  city = $8, country_code = $9, is_default = COALESCE($10, is_default)
            WHERE customer_id = $1 AND id = $2 RETURNING id`,
          [
            id,
            addressId,
            dto.addressType,
            optionalText(dto.label),
            dto.line1.trim(),
            optionalText(dto.line2),
            optionalText(dto.postalCode),
            dto.city.trim(),
            normalizeCountry(dto.countryCode),
            dto.isDefault ?? null,
          ],
        ),
      );
      if (updated.length === 0) throw new NotFoundError('Address');
      await this.record(m, ctx, 'customer.address_updated', id, c.code);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  removeAddress(ctx: TenantContext, id: string, addressId: string): Promise<CustomerView> {
    return this.dataSource.transaction(async (m) => {
      const c = await this.lock(m, ctx, id);
      const removed = returningRows(
        await m.query(`DELETE FROM customer_addresses WHERE customer_id = $1 AND id = $2 RETURNING id`, [
          id,
          addressId,
        ]),
      );
      if (removed.length === 0) throw new NotFoundError('Address');
      await this.record(m, ctx, 'customer.address_removed', id, c.code);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }
}
