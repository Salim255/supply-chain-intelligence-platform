import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../../common/auth/decorators';
import { Permission } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { CustomersService } from '../application/customers.service';
import { CustomersRepository } from '../persistence/customers.repository';
import {
  CreateCustomerDto,
  CustomerAddressDto,
  CustomerListQueryDto,
  CustomerStatusDto,
  UpdateCustomerDto,
} from './customer.dto';

const Read = () => RequirePermissions(Permission.CustomersRead);
const Write = () => RequirePermissions(Permission.CustomersWrite);

@ApiTags('Customers')
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly repository: CustomersRepository,
  ) {}

  @Get()
  @Read()
  @ApiOperation({ summary: 'Search customers by code, name or email' })
  list(@Tenant() ctx: TenantContext, @Query() query: CustomerListQueryDto) {
    return this.repository.list(ctx.organizationId, query);
  }

  @Post()
  @Write()
  create(@Tenant() ctx: TenantContext, @Body() dto: CreateCustomerDto) {
    return this.customers.create(ctx, dto);
  }

  @Get(':id')
  @Read()
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.get(ctx.organizationId, id);
  }

  @Patch(':id')
  @Write()
  update(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customers.update(ctx, id, dto);
  }

  @Patch(':id/status')
  @Write()
  @ApiOperation({ summary: 'Activate, put on hold or archive a customer' })
  setStatus(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CustomerStatusDto,
  ) {
    return this.customers.setStatus(ctx, id, dto.status);
  }

  @Post(':id/addresses')
  @Write()
  addAddress(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CustomerAddressDto,
  ) {
    return this.customers.addAddress(ctx, id, dto);
  }

  @Patch(':id/addresses/:addressId')
  @Write()
  updateAddress(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('addressId', ParseUUIDPipe) addressId: string,
    @Body() dto: CustomerAddressDto,
  ) {
    return this.customers.updateAddress(ctx, id, addressId, dto);
  }

  @Delete(':id/addresses/:addressId')
  @Write()
  @ApiOperation({ summary: 'Remove an address (rejected while a sales order ships to it)' })
  removeAddress(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('addressId', ParseUUIDPipe) addressId: string,
  ) {
    return this.customers.removeAddress(ctx, id, addressId);
  }
}
