import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../../common/auth/decorators';
import { Permission } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { SalesService } from '../application/sales.service';
import { SalesRepository } from '../persistence/sales.repository';
import {
  CreateSalesOrderDto,
  SalesOrderLineDto,
  SalesOrderListQueryDto,
  UpdateSalesOrderDto,
  UpdateSalesOrderLineDto,
} from './sales.dto';

const Read = () => RequirePermissions(Permission.SalesRead);
const Write = () => RequirePermissions(Permission.SalesWrite);

@ApiTags('Sales')
@Controller('sales-orders')
export class SalesController {
  constructor(
    private readonly sales: SalesService,
    private readonly repository: SalesRepository,
  ) {}

  @Get()
  @Read()
  @ApiOperation({ summary: 'Search sales orders by number, customer or customer reference' })
  list(@Tenant() ctx: TenantContext, @Query() query: SalesOrderListQueryDto) {
    return this.repository.list(ctx.organizationId, query);
  }

  @Post()
  @Write()
  @ApiOperation({ summary: 'Create a draft sales order (does not reserve or move stock)' })
  create(@Tenant() ctx: TenantContext, @Body() dto: CreateSalesOrderDto) {
    return this.sales.create(ctx, dto);
  }

  @Get(':id')
  @Read()
  @ApiOperation({ summary: 'Sales order with lines and informational stock availability' })
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.get(ctx.organizationId, id);
  }

  @Patch(':id')
  @Write()
  update(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSalesOrderDto,
  ) {
    return this.sales.update(ctx, id, dto);
  }

  @Post(':id/lines')
  @Write()
  addLine(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SalesOrderLineDto,
  ) {
    return this.sales.addLine(ctx, id, dto);
  }

  @Patch(':id/lines/:lineId')
  @Write()
  updateLine(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() dto: UpdateSalesOrderLineDto,
  ) {
    return this.sales.updateLine(ctx, id, lineId, dto);
  }

  @Delete(':id/lines/:lineId')
  @Write()
  removeLine(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
  ) {
    return this.sales.removeLine(ctx, id, lineId);
  }

  @Post(':id/cancel')
  @Write()
  @HttpCode(200)
  cancel(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.cancel(ctx, id);
  }
}
