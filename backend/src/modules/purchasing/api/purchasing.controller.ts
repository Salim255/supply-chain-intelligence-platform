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
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions, Tenant } from '../../../common/auth/decorators';
import { Permission } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { PurchasingService } from '../application/purchasing.service';
import { PurchasingRepository } from '../persistence/purchasing.repository';
import {
  CreatePurchaseOrderDto,
  CreateReceiptDto,
  PurchaseOrderLineDto,
  PurchaseOrderListQueryDto,
  ReceiptListQueryDto,
  UpdatePurchaseOrderDto,
  UpdatePurchaseOrderLineDto,
} from './purchasing.dto';

const Read = () => RequirePermissions(Permission.PurchasingRead);
const Write = () => RequirePermissions(Permission.PurchasingWrite);

@ApiTags('Purchasing')
@Controller()
export class PurchasingController {
  constructor(
    private readonly purchasing: PurchasingService,
    private readonly repository: PurchasingRepository,
  ) {}

  @Get('purchase-orders')
  @Read()
  @ApiOperation({ summary: 'Search purchase orders by number or supplier' })
  list(@Tenant() ctx: TenantContext, @Query() query: PurchaseOrderListQueryDto) {
    return this.repository.listOrders(ctx.organizationId, query);
  }

  @Post('purchase-orders')
  @Write()
  @ApiOperation({ summary: 'Create a draft purchase order (currency follows the supplier)' })
  create(@Tenant() ctx: TenantContext, @Body() dto: CreatePurchaseOrderDto) {
    return this.purchasing.create(ctx, dto);
  }

  @Get('purchase-orders/:id')
  @Read()
  get(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.getOrder(ctx.organizationId, id);
  }

  @Patch('purchase-orders/:id')
  @Write()
  @ApiOperation({ summary: 'Edit a draft purchase order' })
  update(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
  ) {
    return this.purchasing.update(ctx, id, dto);
  }

  @Post('purchase-orders/:id/lines')
  @Write()
  addLine(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseOrderLineDto,
  ) {
    return this.purchasing.addLine(ctx, id, dto);
  }

  @Patch('purchase-orders/:id/lines/:lineId')
  @Write()
  updateLine(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() dto: UpdatePurchaseOrderLineDto,
  ) {
    return this.purchasing.updateLine(ctx, id, lineId, dto);
  }

  @Delete('purchase-orders/:id/lines/:lineId')
  @Write()
  removeLine(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
  ) {
    return this.purchasing.removeLine(ctx, id, lineId);
  }

  @Post('purchase-orders/:id/confirm')
  @Write()
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm a draft order; it can then be received' })
  confirm(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.purchasing.confirm(ctx, id);
  }

  @Post('purchase-orders/:id/cancel')
  @Write()
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a draft or confirmed order with nothing received' })
  cancel(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.purchasing.cancel(ctx, id);
  }

  @Post('purchase-orders/:id/receipts')
  @RequirePermissions(Permission.PurchasingReceive)
  @ApiOperation({
    summary: 'Receive goods (partial or complete) in one transaction; idempotent per operationId',
    description:
      'Returns 201 for a new receipt and 200 when an identical request with the same operationId is replayed.',
  })
  async receive(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReceiptDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.purchasing.receive(ctx, id, dto);
    res.status(result.replayed ? 200 : 201);
    return result;
  }

  @Get('goods-receipts')
  @Read()
  listReceipts(@Tenant() ctx: TenantContext, @Query() query: ReceiptListQueryDto) {
    return this.repository.listReceipts(ctx.organizationId, query);
  }

  @Get('goods-receipts/:id')
  @Read()
  getReceipt(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.getReceipt(ctx.organizationId, id);
  }
}
