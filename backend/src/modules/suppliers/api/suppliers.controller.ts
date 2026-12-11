import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../../common/auth/decorators';
import { Permission } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { SuppliersService } from '../application/suppliers.service';
import { SuppliersRepository } from '../persistence/suppliers.repository';
import {
  CreateSupplierDto,
  CreateSupplierProductDto,
  SupplierContactDto,
  SupplierListQueryDto,
  SupplierStatusDto,
  UpdateSupplierDto,
  UpdateSupplierProductDto,
} from './supplier.dto';

const Read = () => RequirePermissions(Permission.SuppliersRead);
const Write = () => RequirePermissions(Permission.SuppliersWrite);

@ApiTags('Suppliers')
@Controller('suppliers')
export class SuppliersController {
  constructor(
    private readonly suppliers: SuppliersService,
    private readonly repository: SuppliersRepository,
  ) {}

  @Get()
  @Read()
  @ApiOperation({ summary: 'Search suppliers by code, name or email' })
  list(@Tenant() ctx: TenantContext, @Query() query: SupplierListQueryDto) {
    return this.repository.list(ctx.organizationId, query);
  }

  @Post()
  @Write()
  create(@Tenant() ctx: TenantContext, @Body() dto: CreateSupplierDto) {
    return this.suppliers.create(ctx, dto);
  }

  @Get(':id')
  @Read()
  @ApiOperation({ summary: 'Supplier details with contacts and product catalog' })
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.get(ctx.organizationId, id);
  }

  @Patch(':id')
  @Write()
  update(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
  ) {
    return this.suppliers.update(ctx, id, dto);
  }

  @Patch(':id/status')
  @Write()
  setStatus(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SupplierStatusDto,
  ) {
    return this.suppliers.setStatus(ctx, id, dto.status);
  }

  @Post(':id/contacts')
  @Write()
  addContact(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SupplierContactDto,
  ) {
    return this.suppliers.addContact(ctx, id, dto);
  }

  @Delete(':id/contacts/:contactId')
  @Write()
  removeContact(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
  ) {
    return this.suppliers.removeContact(ctx, id, contactId);
  }

  @Post(':id/products')
  @Write()
  @ApiOperation({
    summary: 'Add a SKU to the supplier catalog with price, lead time and minimum order quantity',
  })
  addProduct(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSupplierProductDto,
  ) {
    return this.suppliers.addProduct(ctx, id, dto);
  }

  @Patch(':id/products/:supplierProductId')
  @Write()
  updateProduct(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('supplierProductId', ParseUUIDPipe) supplierProductId: string,
    @Body() dto: UpdateSupplierProductDto,
  ) {
    return this.suppliers.updateProduct(ctx, id, supplierProductId, dto);
  }

  @Delete(':id/products/:supplierProductId')
  @Write()
  removeProduct(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('supplierProductId', ParseUUIDPipe) supplierProductId: string,
  ) {
    return this.suppliers.removeProduct(ctx, id, supplierProductId);
  }
}
