import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not } from 'typeorm';
import type { TenantContext } from '../../../common/auth/request-context';
import {
  normalizeCode,
  normalizeCountry,
  normalizeLocationCode,
  optionalText,
} from '../../../common/domain/codes';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../../common/errors/domain-errors';
import { AuditService } from '../../audit/audit.service';
import { InventoryRepository } from '../../inventory/persistence/inventory.repository';
import {
  CreateLocationDto,
  CreateWarehouseDto,
  UpdateLocationDto,
  UpdateWarehouseDto,
} from '../api/warehouse.dto';
import { checkParentAssignment, HIERARCHY_MESSAGES } from '../domain/location-hierarchy';
import { StorageLocationEntity, WarehouseEntity } from '../persistence/warehouse.entities';
import { WarehousesRepository } from '../persistence/warehouses.repository';

@Injectable()
export class WarehousesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly repository: WarehousesRepository,
    private readonly audit: AuditService,
    private readonly inventory: InventoryRepository,
  ) {}

  private record(
    m: EntityManager,
    ctx: TenantContext,
    action: string,
    entityType: 'warehouse' | 'storage_location',
    entityId: string,
    summary?: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(
      {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action,
        entityType,
        entityId,
        summary,
        metadata,
        ip: ctx.ip,
      },
      m,
    );
  }

  /** Locks the warehouse row: serialises all hierarchy changes inside one warehouse. */
  private async lockWarehouse(m: EntityManager, ctx: TenantContext, id: string): Promise<WarehouseEntity> {
    const w = await m.findOne(WarehouseEntity, {
      where: { id, organizationId: ctx.organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!w) throw new NotFoundError('Warehouse');
    return w;
  }

  async create(ctx: TenantContext, dto: CreateWarehouseDto) {
    const code = normalizeCode(dto.code, 'Warehouse code');
    return this.dataSource.transaction(async (m) => {
      if (await m.exists(WarehouseEntity, { where: { organizationId: ctx.organizationId, code } })) {
        throw new ConflictError(`A warehouse with code ${code} already exists`);
      }
      const inserted = await m.insert(WarehouseEntity, {
        organizationId: ctx.organizationId,
        code,
        name: dto.name.trim(),
        addressLine1: optionalText(dto.addressLine1),
        city: optionalText(dto.city),
        postalCode: optionalText(dto.postalCode),
        countryCode: normalizeCountry(dto.countryCode),
        status: 'active',
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      await this.record(m, ctx, 'warehouse.created', 'warehouse', id, `${code} ${dto.name}`);
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  async update(ctx: TenantContext, id: string, dto: UpdateWarehouseDto) {
    return this.dataSource.transaction(async (m) => {
      await this.lockWarehouse(m, ctx, id);
      const changes: Partial<WarehouseEntity> = {};
      if (dto.code !== undefined) changes.code = normalizeCode(dto.code, 'Warehouse code');
      if (dto.name !== undefined) changes.name = dto.name.trim();
      if (dto.addressLine1 !== undefined) changes.addressLine1 = optionalText(dto.addressLine1);
      if (dto.city !== undefined) changes.city = optionalText(dto.city);
      if (dto.postalCode !== undefined) changes.postalCode = optionalText(dto.postalCode);
      if (dto.countryCode !== undefined) changes.countryCode = normalizeCountry(dto.countryCode);
      if (Object.keys(changes).length) {
        await m.update(WarehouseEntity, { id, organizationId: ctx.organizationId }, changes);
        await this.record(m, ctx, 'warehouse.updated', 'warehouse', id, undefined, {
          changed: Object.keys(changes),
        });
      }
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  async setStatus(ctx: TenantContext, id: string, status: 'active' | 'archived') {
    return this.dataSource.transaction(async (m) => {
      const w = await this.lockWarehouse(m, ctx, id);
      if (w.status !== status) {
        if (status === 'archived')
          await this.assertNoStock(m, ctx, { warehouseId: id }, `warehouse ${w.code}`);
        await m.update(WarehouseEntity, { id, organizationId: ctx.organizationId }, { status });
        await this.record(
          m,
          ctx,
          status === 'archived' ? 'warehouse.archived' : 'warehouse.activated',
          'warehouse',
          id,
          w.code,
        );
      }
      return this.repository.get(ctx.organizationId, id, m);
    });
  }

  // ---------- Storage locations ----------

  private async validateParent(
    m: EntityManager,
    ctx: TenantContext,
    warehouseId: string,
    locationId: string | null,
    parentId: string | null,
  ): Promise<void> {
    const nodes = await m.find(StorageLocationEntity, {
      where: { organizationId: ctx.organizationId, warehouseId },
      select: { id: true, parentId: true, status: true },
    });
    const violation = checkParentAssignment(locationId, parentId, nodes);
    if (violation) throw new BusinessRuleError(HIERARCHY_MESSAGES[violation]);
    if (parentId && nodes.find((n) => n.id === parentId)?.status !== 'active') {
      throw new BusinessRuleError('The parent location is archived');
    }
  }

  async addLocation(ctx: TenantContext, warehouseId: string, dto: CreateLocationDto) {
    const code = normalizeLocationCode(dto.code);
    return this.dataSource.transaction(async (m) => {
      const w = await this.lockWarehouse(m, ctx, warehouseId);
      if (w.status !== 'active')
        throw new BusinessRuleError('Locations cannot be added to an archived warehouse');
      if (await m.exists(StorageLocationEntity, { where: { warehouseId, code } })) {
        throw new ConflictError(`Location ${code} already exists in warehouse ${w.code}`);
      }
      await this.validateParent(m, ctx, warehouseId, null, dto.parentId ?? null);
      const inserted = await m.insert(StorageLocationEntity, {
        organizationId: ctx.organizationId,
        warehouseId,
        parentId: dto.parentId ?? null,
        code,
        name: dto.name.trim(),
        locationType: dto.locationType ?? 'bin',
        status: 'active',
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      await this.record(m, ctx, 'storage_location.created', 'storage_location', id, `${w.code}/${code}`);
      return this.repository.get(ctx.organizationId, warehouseId, m);
    });
  }

  async updateLocation(ctx: TenantContext, warehouseId: string, locationId: string, dto: UpdateLocationDto) {
    return this.dataSource.transaction(async (m) => {
      await this.lockWarehouse(m, ctx, warehouseId);
      const location = await m.findOne(StorageLocationEntity, {
        where: { id: locationId, warehouseId, organizationId: ctx.organizationId },
      });
      if (!location) throw new NotFoundError('Storage location');
      const changes: Partial<StorageLocationEntity> = {};
      if (dto.name !== undefined) changes.name = dto.name.trim();
      if (dto.locationType !== undefined) changes.locationType = dto.locationType;
      if (dto.parentId !== undefined && dto.parentId !== location.parentId) {
        await this.validateParent(m, ctx, warehouseId, locationId, dto.parentId);
        changes.parentId = dto.parentId;
      }
      if (Object.keys(changes).length) {
        await m.update(StorageLocationEntity, { id: locationId }, changes);
        await this.record(m, ctx, 'storage_location.updated', 'storage_location', locationId, location.code, {
          changed: Object.keys(changes),
        });
      }
      return this.repository.get(ctx.organizationId, warehouseId, m);
    });
  }

  async setLocationStatus(
    ctx: TenantContext,
    warehouseId: string,
    locationId: string,
    status: 'active' | 'archived',
  ) {
    return this.dataSource.transaction(async (m) => {
      const w = await this.lockWarehouse(m, ctx, warehouseId);
      const location = await m.findOne(StorageLocationEntity, {
        where: { id: locationId, warehouseId, organizationId: ctx.organizationId },
      });
      if (!location) throw new NotFoundError('Storage location');
      if (location.status === status) return this.repository.get(ctx.organizationId, warehouseId, m);
      if (status === 'archived') {
        const activeChildren = await m.count(StorageLocationEntity, {
          where: { parentId: locationId, status: Not('archived') },
        });
        if (activeChildren > 0) {
          throw new BusinessRuleError('Archive or move the child locations first');
        }
        await this.assertNoStock(m, ctx, { locationId }, `location ${location.code}`);
      } else {
        if (w.status !== 'active') throw new BusinessRuleError('Activate the warehouse first');
        if (location.parentId) {
          const parent = await m.findOneByOrFail(StorageLocationEntity, { id: location.parentId });
          if (parent.status !== 'active') throw new BusinessRuleError('Activate the parent location first');
        }
      }
      await m.update(StorageLocationEntity, { id: locationId }, { status });
      await this.record(
        m,
        ctx,
        status === 'archived' ? 'storage_location.archived' : 'storage_location.activated',
        'storage_location',
        locationId,
        `${w.code}/${location.code}`,
      );
      return this.repository.get(ctx.organizationId, warehouseId, m);
    });
  }

  /** Archival guard: stock must be issued or adjusted out of a warehouse or location before archiving it. */
  private async assertNoStock(
    m: EntityManager,
    ctx: TenantContext,
    scope: { warehouseId?: string; locationId?: string },
    label: string,
  ): Promise<void> {
    const holds = await this.inventory.holdsStock(m, ctx.organizationId, {
      warehouseId: scope.warehouseId,
      storageLocationId: scope.locationId,
    });
    if (holds) {
      throw new BusinessRuleError(`Cannot archive ${label}: it still holds stock`);
    }
  }
}
