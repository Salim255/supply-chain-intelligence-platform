import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../../common/auth/decorators';
import { Permission } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { WarehousesService } from '../application/warehouses.service';
import { WarehousesRepository } from '../persistence/warehouses.repository';
import {
  CreateLocationDto,
  CreateWarehouseDto,
  LocationSearchQueryDto,
  UpdateLocationDto,
  UpdateWarehouseDto,
  WarehouseListQueryDto,
} from './warehouse.dto';

const Read = () => RequirePermissions(Permission.WarehousesRead);
const Write = () => RequirePermissions(Permission.WarehousesWrite);

@ApiTags('Warehouses and storage locations')
@Controller()
export class WarehousesController {
  constructor(
    private readonly warehouses: WarehousesService,
    private readonly repository: WarehousesRepository,
  ) {}

  @Get('warehouses')
  @Read()
  list(@Tenant() ctx: TenantContext, @Query() query: WarehouseListQueryDto) {
    return this.repository.list(ctx.organizationId, query);
  }

  @Post('warehouses')
  @Write()
  create(@Tenant() ctx: TenantContext, @Body() dto: CreateWarehouseDto) {
    return this.warehouses.create(ctx, dto);
  }

  @Get('warehouses/:id')
  @Read()
  @ApiOperation({ summary: 'Warehouse details with its storage location hierarchy' })
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.get(ctx.organizationId, id);
  }

  @Patch('warehouses/:id')
  @Write()
  update(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return this.warehouses.update(ctx, id, dto);
  }

  @Post('warehouses/:id/archive')
  @Write()
  @HttpCode(200)
  @ApiOperation({ summary: 'Archive a warehouse (rejected while it holds stock)' })
  archive(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.warehouses.setStatus(ctx, id, 'archived');
  }

  @Post('warehouses/:id/activate')
  @Write()
  @HttpCode(200)
  activate(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.warehouses.setStatus(ctx, id, 'active');
  }

  @Post('warehouses/:id/locations')
  @Write()
  @ApiOperation({ summary: 'Add a storage location (optionally under a parent location)' })
  addLocation(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateLocationDto,
  ) {
    return this.warehouses.addLocation(ctx, id, dto);
  }

  @Patch('warehouses/:id/locations/:locationId')
  @Write()
  @ApiOperation({ summary: 'Rename, retype or move a location (circular hierarchies are rejected)' })
  updateLocation(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.warehouses.updateLocation(ctx, id, locationId, dto);
  }

  @Post('warehouses/:id/locations/:locationId/archive')
  @Write()
  @HttpCode(200)
  @ApiOperation({ summary: 'Archive a location (rejected while it holds stock or has active children)' })
  archiveLocation(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ) {
    return this.warehouses.setLocationStatus(ctx, id, locationId, 'archived');
  }

  @Post('warehouses/:id/locations/:locationId/activate')
  @Write()
  @HttpCode(200)
  activateLocation(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ) {
    return this.warehouses.setLocationStatus(ctx, id, locationId, 'active');
  }

  @Get('storage-locations')
  @RequirePermissions(Permission.WarehousesRead)
  @ApiOperation({ summary: 'Search active storage locations (pickers)' })
  searchLocations(@Tenant() ctx: TenantContext, @Query() query: LocationSearchQueryDto) {
    return this.repository.searchLocations(ctx.organizationId, query);
  }
}
