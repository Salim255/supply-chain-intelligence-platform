import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { likePattern, Page, pageOffset, toPage } from '../../../common/pagination/pagination';
import { LocationSearchQueryDto, WarehouseListQueryDto } from '../api/warehouse.dto';
import { buildPaths } from '../domain/location-hierarchy';
import { StorageLocationEntity, WarehouseEntity } from './warehouse.entities';

export interface LocationView {
  id: string;
  warehouseId: string;
  parentId: string | null;
  code: string;
  name: string;
  locationType: string;
  status: string;
  path: string;
  depth: number;
}

@Injectable()
export class WarehousesRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(organizationId: string, q: WarehouseListQueryDto) {
    const params: unknown[] = [organizationId];
    let where = 'w.organization_id = $1';
    if (q.status) {
      params.push(q.status);
      where += ` AND w.status = $${params.length}`;
    }
    if (q.search) {
      params.push(likePattern(q.search));
      where += ` AND (w.code ILIKE $${params.length} OR w.name ILIKE $${params.length} OR w.city ILIKE $${params.length})`;
    }
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM warehouses w WHERE ${where}`,
      params,
    );
    const rows = await this.dataSource.query<
      Array<{
        id: string;
        code: string;
        name: string;
        city: string | null;
        country_code: string | null;
        status: string;
        location_count: string;
        on_hand_units: string;
        sku_count: string;
      }>
    >(
      `SELECT w.id, w.code, w.name, w.city, w.country_code, w.status,
              (SELECT COUNT(*) FROM storage_locations l WHERE l.warehouse_id = w.id AND l.status = 'active') AS location_count,
              (SELECT COALESCE(SUM(b.on_hand), 0) FROM inventory_balances b WHERE b.warehouse_id = w.id) AS on_hand_units,
              (SELECT COUNT(DISTINCT b.product_variant_id) FROM inventory_balances b
                WHERE b.warehouse_id = w.id AND b.on_hand > 0) AS sku_count
         FROM warehouses w WHERE ${where}
        ORDER BY w.code ${q.sortDirection === 'desc' ? 'DESC' : 'ASC'}
        LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      params,
    );
    return toPage(
      rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        city: r.city,
        countryCode: r.country_code,
        status: r.status,
        locationCount: Number(r.location_count),
        onHandUnits: Number(r.on_hand_units),
        skuCount: Number(r.sku_count),
      })),
      Number(count),
      q,
    );
  }

  async locations(
    organizationId: string,
    warehouseId: string,
    manager: EntityManager = this.dataSource.manager,
  ) {
    const rows = await manager.find(StorageLocationEntity, {
      where: { organizationId, warehouseId },
      order: { code: 'ASC' },
    });
    const paths = buildPaths(rows);
    const depthOf = (id: string): number => paths.get(id)!.split(' / ').length - 1;
    return rows
      .map((l): LocationView => ({
        id: l.id,
        warehouseId: l.warehouseId,
        parentId: l.parentId,
        code: l.code,
        name: l.name,
        locationType: l.locationType,
        status: l.status,
        path: paths.get(l.id)!,
        depth: depthOf(l.id),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  async get(organizationId: string, id: string, manager: EntityManager = this.dataSource.manager) {
    const w = await manager.findOne(WarehouseEntity, { where: { id, organizationId } });
    if (!w) throw new NotFoundError('Warehouse');
    return {
      id: w.id,
      code: w.code,
      name: w.name,
      addressLine1: w.addressLine1,
      city: w.city,
      postalCode: w.postalCode,
      countryCode: w.countryCode,
      status: w.status,
      createdAt: w.createdAt.toISOString(),
      updatedAt: w.updatedAt.toISOString(),
      locations: await this.locations(organizationId, id, manager),
    };
  }

  /** Active locations for pickers in inventory and receiving forms. */
  async searchLocations(
    organizationId: string,
    q: LocationSearchQueryDto,
  ): Promise<Page<LocationView & { warehouseCode: string }>> {
    const params: unknown[] = [organizationId];
    let where = `l.organization_id = $1 AND l.status = 'active' AND w.status = 'active'`;
    if (q.warehouseId) {
      params.push(q.warehouseId);
      where += ` AND l.warehouse_id = $${params.length}`;
    }
    if (q.search) {
      params.push(likePattern(q.search));
      where += ` AND (l.code ILIKE $${params.length} OR l.name ILIKE $${params.length})`;
    }
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id WHERE ${where}`,
      params,
    );
    const rows = await this.dataSource.query<
      Array<{ id: string; warehouse_id: string; warehouse_code: string }>
    >(
      `SELECT l.id, l.warehouse_id, w.code AS warehouse_code
         FROM storage_locations l JOIN warehouses w ON w.id = l.warehouse_id
        WHERE ${where} ORDER BY w.code, l.code LIMIT ${q.pageSize} OFFSET ${pageOffset(q)}`,
      params,
    );
    // Paths need the whole warehouse tree; load each involved warehouse once.
    const byWarehouse = new Map<string, LocationView[]>();
    for (const wid of new Set(rows.map((r) => r.warehouse_id))) {
      byWarehouse.set(wid, await this.locations(organizationId, wid));
    }
    const items = rows.map((r) => ({
      ...byWarehouse.get(r.warehouse_id)!.find((l) => l.id === r.id)!,
      warehouseCode: r.warehouse_code,
    }));
    return toPage(items, Number(count), q);
  }
}
