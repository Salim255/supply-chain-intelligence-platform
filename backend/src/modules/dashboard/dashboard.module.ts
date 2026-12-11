import { Controller, Get, Module } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../common/auth/decorators';
import { Permission } from '../../common/auth/permissions';
import type { TenantContext } from '../../common/auth/request-context';
import { DashboardRepository } from './dashboard.repository';

@ApiTags('Dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly repository: DashboardRepository) {}

  @Get()
  @RequirePermissions(Permission.DashboardRead)
  @ApiOperation({
    summary: 'Operational KPIs from live data',
    description:
      'Each section is included only when the caller may read the underlying data (products, inventory, purchasing, sales).',
  })
  async summary(@Tenant() ctx: TenantContext) {
    const can = (p: (typeof Permission)[keyof typeof Permission]) => ctx.permissions.has(p);
    const org = ctx.organizationId;
    const [catalog, inventory, purchasing, sales] = await Promise.all([
      can(Permission.ProductsRead) ? this.repository.catalog(org) : null,
      can(Permission.InventoryRead) ? this.repository.inventory(org) : null,
      can(Permission.PurchasingRead) ? this.repository.purchasing(org) : null,
      can(Permission.SalesRead) ? this.repository.sales(org) : null,
    ]);
    return { generatedAt: new Date().toISOString(), catalog, inventory, purchasing, sales };
  }
}

@Module({
  controllers: [DashboardController],
  providers: [DashboardRepository],
})
export class DashboardModule {}
