import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import type { TenantContext } from '../../../common/auth/request-context';
import { normalizeSku, optionalText } from '../../../common/domain/codes';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../common/errors/domain-errors';
import { AuditService } from '../../audit/audit.service';
import {
  CategoryDto,
  CreateProductDto,
  CreateUnitOfMeasureDto,
  CreateVariantDto,
  UpdateProductDto,
  UpdateVariantDto,
} from '../api/product.dto';
import {
  ProductCategoryEntity,
  ProductEntity,
  ProductVariantEntity,
  UnitOfMeasureEntity,
} from '../persistence/product.entities';
import { ProductsRepository } from '../persistence/products.repository';

function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23503';
}

/** Use cases of the product catalog (categories, units, products, SKUs). */
@Injectable()
export class ProductsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly repository: ProductsRepository,
    private readonly audit: AuditService,
  ) {}

  private auditEntry(
    ctx: TenantContext,
    action: string,
    entityType: string,
    entityId: string,
    summary?: string,
  ) {
    return {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action,
      entityType,
      entityId,
      summary,
      ip: ctx.ip,
    };
  }

  // ---------- Units of measure ----------

  async createUnit(ctx: TenantContext, dto: CreateUnitOfMeasureDto) {
    const code = dto.code.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,16}$/.test(code))
      throw new ValidationError('Unit code must be 1–16 characters A–Z or 0–9');
    return this.dataSource.transaction(async (m) => {
      const inserted = await m.insert(UnitOfMeasureEntity, {
        organizationId: ctx.organizationId,
        code,
        name: dto.name.trim(),
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      await this.audit.record(
        this.auditEntry(ctx, 'unit_of_measure.created', 'unit_of_measure', id, code),
        m,
      );
      return { id, code, name: dto.name.trim() };
    });
  }

  // ---------- Categories ----------

  async createCategory(ctx: TenantContext, dto: CategoryDto) {
    return this.dataSource.transaction(async (m) => {
      const inserted = await m.insert(ProductCategoryEntity, {
        organizationId: ctx.organizationId,
        name: dto.name.trim(),
        description: optionalText(dto.description),
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      await this.audit.record(
        this.auditEntry(ctx, 'product_category.created', 'product_category', id, dto.name),
        m,
      );
      return { id, name: dto.name.trim(), description: optionalText(dto.description), productCount: 0 };
    });
  }

  async updateCategory(ctx: TenantContext, id: string, dto: CategoryDto) {
    return this.dataSource.transaction(async (m) => {
      const result = await m.update(
        ProductCategoryEntity,
        { id, organizationId: ctx.organizationId },
        { name: dto.name.trim(), description: optionalText(dto.description) },
      );
      if (!result.affected) throw new NotFoundError('Category');
      await this.audit.record(
        this.auditEntry(ctx, 'product_category.updated', 'product_category', id, dto.name),
        m,
      );
      return (await this.repository.listCategories(ctx.organizationId)).find((c) => c.id === id)!;
    });
  }

  async deleteCategory(ctx: TenantContext, id: string): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const [{ count }] = await m.query<Array<{ count: string }>>(
        `SELECT COUNT(*) AS count FROM products WHERE organization_id = $1 AND category_id = $2`,
        [ctx.organizationId, id],
      );
      if (Number(count) > 0) {
        throw new BusinessRuleError('The category still contains products; move or archive them first');
      }
      const result = await m.delete(ProductCategoryEntity, { id, organizationId: ctx.organizationId });
      if (!result.affected) throw new NotFoundError('Category');
      await this.audit.record(this.auditEntry(ctx, 'product_category.deleted', 'product_category', id), m);
    });
  }

  // ---------- Products ----------

  private async assertCategory(m: EntityManager, ctx: TenantContext, categoryId: string | null | undefined) {
    if (!categoryId) return;
    const exists = await m.exists(ProductCategoryEntity, {
      where: { id: categoryId, organizationId: ctx.organizationId },
    });
    if (!exists) throw new ValidationError('Category not found in this organization');
  }

  private async assertUnit(m: EntityManager, ctx: TenantContext, unitId: string) {
    const exists = await m.exists(UnitOfMeasureEntity, {
      where: { id: unitId, organizationId: ctx.organizationId },
    });
    if (!exists) throw new ValidationError('Unit of measure not found in this organization');
  }

  private async lockProduct(m: EntityManager, ctx: TenantContext, id: string): Promise<ProductEntity> {
    const product = await m.findOne(ProductEntity, {
      where: { id, organizationId: ctx.organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!product) throw new NotFoundError('Product');
    return product;
  }

  private async insertVariant(
    m: EntityManager,
    ctx: TenantContext,
    productId: string,
    dto: CreateVariantDto,
  ) {
    await this.assertUnit(m, ctx, dto.unitOfMeasureId);
    const sku = normalizeSku(dto.sku);
    const duplicate = await m.exists(ProductVariantEntity, {
      where: { organizationId: ctx.organizationId, sku },
    });
    if (duplicate) throw new ConflictError(`A SKU with code ${sku} already exists in this organization`);
    const inserted = await m.insert(ProductVariantEntity, {
      organizationId: ctx.organizationId,
      productId,
      sku,
      name: dto.name.trim(),
      unitOfMeasureId: dto.unitOfMeasureId,
      barcode: optionalText(dto.barcode),
      attributes: dto.attributes ?? {},
      status: 'active',
    });
    const id = (inserted.identifiers[0] as { id: string }).id;
    await this.audit.record(this.auditEntry(ctx, 'product_variant.created', 'product_variant', id, sku), m);
    return id;
  }

  async createProduct(ctx: TenantContext, dto: CreateProductDto) {
    const skus = (dto.variants ?? []).map((v) => normalizeSku(v.sku));
    if (new Set(skus).size !== skus.length) throw new ValidationError('Duplicate SKU codes in the request');
    return this.dataSource.transaction(async (m) => {
      await this.assertCategory(m, ctx, dto.categoryId);
      const inserted = await m.insert(ProductEntity, {
        organizationId: ctx.organizationId,
        categoryId: dto.categoryId ?? null,
        name: dto.name.trim(),
        description: optionalText(dto.description),
        brand: optionalText(dto.brand),
        status: 'active',
        createdBy: ctx.userId,
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      await this.audit.record(this.auditEntry(ctx, 'product.created', 'product', id, dto.name), m);
      for (const variant of dto.variants ?? []) await this.insertVariant(m, ctx, id, variant);
      return this.repository.getProduct(ctx.organizationId, id, m);
    });
  }

  async updateProduct(ctx: TenantContext, id: string, dto: UpdateProductDto) {
    return this.dataSource.transaction(async (m) => {
      const before = await this.lockProduct(m, ctx, id);
      if (dto.categoryId !== undefined) await this.assertCategory(m, ctx, dto.categoryId);
      const changes: Partial<ProductEntity> = {};
      if (dto.name !== undefined) changes.name = dto.name.trim();
      if (dto.description !== undefined) changes.description = optionalText(dto.description);
      if (dto.brand !== undefined) changes.brand = optionalText(dto.brand);
      if (dto.categoryId !== undefined) changes.categoryId = dto.categoryId;
      if (Object.keys(changes).length > 0) {
        await m.update(ProductEntity, { id, organizationId: ctx.organizationId }, changes);
        await this.audit.record(
          {
            ...this.auditEntry(ctx, 'product.updated', 'product', id, before.name),
            metadata: { changed: Object.keys(changes) },
          },
          m,
        );
      }
      return this.repository.getProduct(ctx.organizationId, id, m);
    });
  }

  /** Archiving a product also archives its SKUs; archived records stay for history and can be reactivated. */
  async setProductStatus(ctx: TenantContext, id: string, status: 'active' | 'archived') {
    return this.dataSource.transaction(async (m) => {
      const product = await this.lockProduct(m, ctx, id);
      if (product.status === status) return this.repository.getProduct(ctx.organizationId, id, m);
      await m.update(ProductEntity, { id, organizationId: ctx.organizationId }, { status });
      if (status === 'archived') {
        await m.update(
          ProductVariantEntity,
          { productId: id, organizationId: ctx.organizationId },
          { status },
        );
      }
      await this.audit.record(
        this.auditEntry(
          ctx,
          status === 'archived' ? 'product.archived' : 'product.activated',
          'product',
          id,
          product.name,
        ),
        m,
      );
      return this.repository.getProduct(ctx.organizationId, id, m);
    });
  }

  /**
   * Hard delete is only possible for products that were never used. Any reference from
   * supplier catalogs, stock movements, purchase or sales orders is protected by
   * ON DELETE RESTRICT foreign keys; the user is told to archive instead.
   */
  async deleteProduct(ctx: TenantContext, id: string): Promise<void> {
    try {
      await this.dataSource.transaction(async (m) => {
        const product = await this.lockProduct(m, ctx, id);
        await m.delete(ProductVariantEntity, { productId: id, organizationId: ctx.organizationId });
        await m.delete(ProductEntity, { id, organizationId: ctx.organizationId });
        await this.audit.record(this.auditEntry(ctx, 'product.deleted', 'product', id, product.name), m);
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new ConflictError(
          'This product is referenced by business records (supplier catalogs, stock or orders) and cannot be deleted; archive it instead',
        );
      }
      throw error;
    }
  }

  // ---------- SKUs ----------

  async addVariant(ctx: TenantContext, productId: string, dto: CreateVariantDto) {
    return this.dataSource.transaction(async (m) => {
      const product = await this.lockProduct(m, ctx, productId);
      if (product.status !== 'active')
        throw new BusinessRuleError('SKUs cannot be added to an archived product');
      const id = await this.insertVariant(m, ctx, productId, dto);
      return this.repository.getVariant(ctx.organizationId, id, m);
    });
  }

  async updateVariant(ctx: TenantContext, id: string, dto: UpdateVariantDto) {
    return this.dataSource.transaction(async (m) => {
      const variant = await m.findOne(ProductVariantEntity, {
        where: { id, organizationId: ctx.organizationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!variant) throw new NotFoundError('SKU');
      if (dto.unitOfMeasureId) await this.assertUnit(m, ctx, dto.unitOfMeasureId);
      const changes: Partial<ProductVariantEntity> = {};
      if (dto.name !== undefined) changes.name = dto.name.trim();
      if (dto.unitOfMeasureId !== undefined) changes.unitOfMeasureId = dto.unitOfMeasureId;
      if (dto.barcode !== undefined) changes.barcode = optionalText(dto.barcode);
      if (dto.attributes !== undefined) changes.attributes = dto.attributes;
      if (Object.keys(changes).length > 0) {
        await m.update(ProductVariantEntity, { id, organizationId: ctx.organizationId }, changes);
        await this.audit.record(
          {
            ...this.auditEntry(ctx, 'product_variant.updated', 'product_variant', id, variant.sku),
            metadata: { changed: Object.keys(changes) },
          },
          m,
        );
      }
      return this.repository.getVariant(ctx.organizationId, id, m);
    });
  }

  async setVariantStatus(ctx: TenantContext, id: string, status: 'active' | 'archived') {
    return this.dataSource.transaction(async (m) => {
      const variant = await m.findOne(ProductVariantEntity, {
        where: { id, organizationId: ctx.organizationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!variant) throw new NotFoundError('SKU');
      if (status === 'active') {
        const product = await m.findOneByOrFail(ProductEntity, { id: variant.productId });
        if (product.status !== 'active')
          throw new BusinessRuleError('Activate the product before activating its SKUs');
      }
      if (variant.status !== status) {
        await m.update(ProductVariantEntity, { id, organizationId: ctx.organizationId }, { status });
        await this.audit.record(
          this.auditEntry(
            ctx,
            status === 'archived' ? 'product_variant.archived' : 'product_variant.activated',
            'product_variant',
            id,
            variant.sku,
          ),
          m,
        );
      }
      return this.repository.getVariant(ctx.organizationId, id, m);
    });
  }
}
