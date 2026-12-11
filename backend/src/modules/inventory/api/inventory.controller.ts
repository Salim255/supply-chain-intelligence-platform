import { Body, Controller, Get, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions, Tenant } from '../../../common/auth/decorators';
import { Permission } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { InventoryService } from '../application/inventory.service';
import { InventoryRepository } from '../persistence/inventory.repository';
import { BalanceQueryDto, CreateAdjustmentDto, MovementQueryDto } from './inventory.dto';

@ApiTags('Inventory')
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly repository: InventoryRepository,
  ) {}

  @Get('balances')
  @RequirePermissions(Permission.InventoryRead)
  @ApiOperation({
    summary: 'Stock on hand per SKU and storage location (on hand, reserved, blocked, available)',
  })
  balances(@Tenant() ctx: TenantContext, @Query() query: BalanceQueryDto) {
    return this.repository.balances(ctx.organizationId, query);
  }

  @Get('movements')
  @RequirePermissions(Permission.InventoryRead)
  @ApiOperation({ summary: 'Immutable stock movement ledger, newest first' })
  movements(@Tenant() ctx: TenantContext, @Query() query: MovementQueryDto) {
    return this.repository.movements(ctx.organizationId, query);
  }

  @Get('reconciliation')
  @RequirePermissions(Permission.InventoryRead)
  @ApiOperation({ summary: 'Verify that every balance equals the sum of its movements' })
  reconciliation(@Tenant() ctx: TenantContext) {
    return this.repository.reconcile(ctx.organizationId);
  }

  @Post('adjustments')
  @RequirePermissions(Permission.InventoryAdjust)
  @ApiOperation({
    summary: 'Record opening stock, a correction or an issue (idempotent per operationId)',
    description:
      'Returns 201 for a new operation and 200 when an identical request with the same operationId is replayed.',
  })
  async adjust(
    @Tenant() ctx: TenantContext,
    @Body() dto: CreateAdjustmentDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.inventory.adjust(ctx, dto);
    res.status(result.replayed ? 200 : 201);
    return { ...result.adjustment, replayed: result.replayed };
  }
}
