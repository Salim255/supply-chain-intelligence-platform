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
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../common/errors/domain-errors';
import { normalizeMoney } from '../../../common/money/money';
import { AuditService } from '../../audit/audit.service';
import { ProductVariantEntity } from '../../products/persistence/product.entities';
import {
  CreateSupplierDto,
  CreateSupplierProductDto,
  SupplierContactDto,
  UpdateSupplierDto,
  UpdateSupplierProductDto,
} from '../api/supplier.dto';
import {
  SupplierContactEntity,
  SupplierEntity,
  SupplierProductEntity,
  SupplierStatus,
} from '../persistence/supplier.entities';
import { SuppliersRepository } from '../persistence/suppliers.repository';

/** Use cases for suppliers, their contacts and their product catalogs. */
@Injectable()
export class SuppliersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly repository: SuppliersRepository,
    private readonly audit: AuditService,
  ) {}

  private record(
    m: EntityManager,
    ctx: TenantContext,
    action: string,
    entityId: string,
    summary?: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(
      {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action,
        entityType: 'supplier',
        entityId,
        summary,
        metadata,
        ip: ctx.ip,
      },
      m,
    );
  }

  private async lock(m: EntityManager, ctx: TenantContext, id: string): Promise<SupplierEntity> {
    const supplier = await m.findOne(SupplierEntity, {
      where: { id, organizationId: ctx.organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!supplier) throw new NotFoundError('Supplier');
    return supplier;
  }

  async create(ctx: TenantContext, dto: CreateSupplierDto) {
    const code = normalizeCode(dto.code, 'Supplier code');
    return this.dataSource.transaction(async (m) => {
      if (await m.exists(SupplierEntity, { where: { organizationId: ctx.organizationId, code } })) {
        throw new ConflictError(`A supplier with code ${code} already exists`);
      }
      const inserted = await m.insert(SupplierEntity, {
        organizationId: ctx.organizationId,
        code,
        name: dto.name.trim(),
        status: 'active',
        email: optionalText(dto.email)?.toLowerCase() ?? null,
        phone: optionalText(dto.phone),
        website: optionalText(dto.website),
        addressLine1: optionalText(dto.addressLine1),
        city: optionalText(dto.city),
        countryCode: normalizeCountry(dto.countryCode),
        currency: normalizeCurrency(dto.currency),
        paymentTermsDays: dto.paymentTermsDays ?? 30,
        notes: optionalText(dto.notes),
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      await this.record(m, ctx, 'supplier.created', id, `${code} ${dto.name}`);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  async update(ctx: TenantContext, id: string, dto: UpdateSupplierDto) {
    return this.dataSource.transaction(async (m) => {
      await this.lock(m, ctx, id);
      const changes: Partial<SupplierEntity> = {};
      if (dto.code !== undefined) changes.code = normalizeCode(dto.code, 'Supplier code');
      if (dto.name !== undefined) changes.name = dto.name.trim();
      if (dto.email !== undefined) changes.email = optionalText(dto.email)?.toLowerCase() ?? null;
      if (dto.phone !== undefined) changes.phone = optionalText(dto.phone);
      if (dto.website !== undefined) changes.website = optionalText(dto.website);
      if (dto.addressLine1 !== undefined) changes.addressLine1 = optionalText(dto.addressLine1);
      if (dto.city !== undefined) changes.city = optionalText(dto.city);
      if (dto.countryCode !== undefined) changes.countryCode = normalizeCountry(dto.countryCode);
      if (dto.currency !== undefined) changes.currency = normalizeCurrency(dto.currency);
      if (dto.paymentTermsDays !== undefined) changes.paymentTermsDays = dto.paymentTermsDays;
      if (dto.notes !== undefined) changes.notes = optionalText(dto.notes);
      if (Object.keys(changes).length) {
        await m.update(SupplierEntity, { id, organizationId: ctx.organizationId }, changes);
        await this.record(m, ctx, 'supplier.updated', id, undefined, { changed: Object.keys(changes) });
      }
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  async setStatus(ctx: TenantContext, id: string, status: SupplierStatus) {
    return this.dataSource.transaction(async (m) => {
      const supplier = await this.lock(m, ctx, id);
      if (supplier.status !== status) {
        await m.update(SupplierEntity, { id, organizationId: ctx.organizationId }, { status });
        await this.record(m, ctx, 'supplier.status_changed', id, `${supplier.status} → ${status}`);
      }
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  // ---------- Contacts ----------

  async addContact(ctx: TenantContext, supplierId: string, dto: SupplierContactDto) {
    return this.dataSource.transaction(async (m) => {
      await this.lock(m, ctx, supplierId);
      if (dto.isPrimary) {
        await m.update(
          SupplierContactEntity,
          { supplierId, organizationId: ctx.organizationId },
          { isPrimary: false },
        );
      }
      await m.insert(SupplierContactEntity, {
        organizationId: ctx.organizationId,
        supplierId,
        name: dto.name.trim(),
        roleTitle: optionalText(dto.roleTitle),
        email: optionalText(dto.email)?.toLowerCase() ?? null,
        phone: optionalText(dto.phone),
        isPrimary: dto.isPrimary ?? false,
      });
      await this.record(m, ctx, 'supplier.contact_added', supplierId, dto.name);
      return this.repository.get(ctx.organizationId, supplierId, m);
    });
  }

  async removeContact(ctx: TenantContext, supplierId: string, contactId: string) {
    return this.dataSource.transaction(async (m) => {
      await this.lock(m, ctx, supplierId);
      const result = await m.delete(SupplierContactEntity, {
        id: contactId,
        supplierId,
        organizationId: ctx.organizationId,
      });
      if (!result.affected) throw new NotFoundError('Contact');
      await this.record(m, ctx, 'supplier.contact_removed', supplierId);
      return this.repository.get(ctx.organizationId, supplierId, m);
    });
  }

  // ---------- Supplier product catalog ----------

  async addProduct(ctx: TenantContext, supplierId: string, dto: CreateSupplierProductDto) {
    return this.dataSource.transaction(async (m) => {
      const supplier = await this.lock(m, ctx, supplierId);
      if (supplier.status === 'archived')
        throw new BusinessRuleError('Archived suppliers cannot receive catalog changes');
      const variant = await m.findOne(ProductVariantEntity, {
        where: { id: dto.productVariantId, organizationId: ctx.organizationId },
      });
      if (!variant) throw new ValidationError('SKU not found in this organization');
      if (variant.status !== 'active') throw new BusinessRuleError(`SKU ${variant.sku} is archived`);
      const exists = await m.exists(SupplierProductEntity, {
        where: { supplierId, productVariantId: variant.id },
      });
      if (exists) throw new ConflictError(`${supplier.name} already offers SKU ${variant.sku}`);
      if (dto.isPreferred) await this.clearPreferred(m, ctx, variant.id);
      await m.insert(SupplierProductEntity, {
        organizationId: ctx.organizationId,
        supplierId,
        productVariantId: variant.id,
        supplierSku: optionalText(dto.supplierSku),
        purchasePrice: normalizeMoney(dto.purchasePrice),
        currency: dto.currency ? normalizeCurrency(dto.currency) : supplier.currency,
        leadTimeDays: dto.leadTimeDays,
        minOrderQuantity: dto.minOrderQuantity ?? 1,
        isPreferred: dto.isPreferred ?? false,
        status: 'active',
      });
      await this.record(
        m,
        ctx,
        'supplier.product_added',
        supplierId,
        `${variant.sku} @ ${dto.purchasePrice}`,
        {
          sku: variant.sku,
          purchasePrice: normalizeMoney(dto.purchasePrice),
          leadTimeDays: dto.leadTimeDays,
        },
      );
      return this.repository.get(ctx.organizationId, supplierId, m);
    });
  }

  async updateProduct(
    ctx: TenantContext,
    supplierId: string,
    supplierProductId: string,
    dto: UpdateSupplierProductDto,
  ) {
    return this.dataSource.transaction(async (m) => {
      await this.lock(m, ctx, supplierId);
      const sp = await m.findOne(SupplierProductEntity, {
        where: { id: supplierProductId, supplierId, organizationId: ctx.organizationId },
      });
      if (!sp) throw new NotFoundError('Supplier product');
      const changes: Partial<SupplierProductEntity> = {};
      if (dto.supplierSku !== undefined) changes.supplierSku = optionalText(dto.supplierSku);
      if (dto.purchasePrice !== undefined) changes.purchasePrice = normalizeMoney(dto.purchasePrice);
      if (dto.leadTimeDays !== undefined) changes.leadTimeDays = dto.leadTimeDays;
      if (dto.minOrderQuantity !== undefined) changes.minOrderQuantity = dto.minOrderQuantity;
      if (dto.status !== undefined) changes.status = dto.status;
      if (dto.isPreferred !== undefined) {
        if (dto.isPreferred) await this.clearPreferred(m, ctx, sp.productVariantId);
        changes.isPreferred = dto.isPreferred;
      }
      if (Object.keys(changes).length) {
        await m.update(SupplierProductEntity, { id: sp.id }, changes);
        await this.record(m, ctx, 'supplier.product_updated', supplierId, undefined, {
          supplierProductId: sp.id,
          changed: Object.keys(changes),
        });
      }
      return this.repository.get(ctx.organizationId, supplierId, m);
    });
  }

  async removeProduct(ctx: TenantContext, supplierId: string, supplierProductId: string) {
    return this.dataSource.transaction(async (m) => {
      await this.lock(m, ctx, supplierId);
      const result = await m.delete(SupplierProductEntity, {
        id: supplierProductId,
        supplierId,
        organizationId: ctx.organizationId,
      });
      if (!result.affected) throw new NotFoundError('Supplier product');
      await this.record(m, ctx, 'supplier.product_removed', supplierId, undefined, { supplierProductId });
      return this.repository.get(ctx.organizationId, supplierId, m);
    });
  }

  /** At most one preferred supplier per SKU. */
  private async clearPreferred(m: EntityManager, ctx: TenantContext, variantId: string) {
    await m.update(
      SupplierProductEntity,
      { organizationId: ctx.organizationId, productVariantId: variantId, isPreferred: true },
      { isPreferred: false },
    );
  }
}
