import { Body, Controller, Get, Injectable, Module, Patch } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { DataSource } from 'typeorm';
import { CurrentAuth, RequirePermissions, Tenant } from '../../common/auth/decorators';
import { Permission } from '../../common/auth/permissions';
import type { AuthContext, TenantContext } from '../../common/auth/request-context';
import { AuditService } from '../audit/audit.service';
import { OrganizationEntity } from './persistence/organization.entity';

export class UpdateOrganizationDto {
  @ApiProperty({ example: 'Northwind Distribution (synthetic)' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;
}

function toView(o: OrganizationEntity) {
  return {
    id: o.id,
    code: o.code,
    name: o.name,
    baseCurrency: o.baseCurrency,
    status: o.status,
    isSynthetic: o.isSynthetic,
    createdAt: o.createdAt.toISOString(),
  };
}

@Injectable()
export class OrganizationsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async mine(ctx: AuthContext) {
    const rows = await this.dataSource
      .getRepository(OrganizationEntity)
      .createQueryBuilder('o')
      .innerJoin('organization_members', 'm', 'm.organization_id = o.id')
      .where('m.user_id = :userId AND m.status = :active AND o.status = :active', {
        userId: ctx.userId,
        active: 'active',
      })
      .orderBy('o.name')
      .getMany();
    return rows.map(toView);
  }

  async current(ctx: TenantContext) {
    return toView(
      await this.dataSource.manager.findOneByOrFail(OrganizationEntity, { id: ctx.organizationId }),
    );
  }

  async update(ctx: TenantContext, dto: UpdateOrganizationDto) {
    await this.dataSource.transaction(async (manager) => {
      const before = await manager.findOneByOrFail(OrganizationEntity, { id: ctx.organizationId });
      await manager.update(OrganizationEntity, { id: ctx.organizationId }, { name: dto.name.trim() });
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: 'organization.updated',
          entityType: 'organization',
          entityId: ctx.organizationId,
          metadata: { before: { name: before.name }, after: { name: dto.name.trim() } },
          ip: ctx.ip,
        },
        manager,
      );
    });
    return this.current(ctx);
  }
}

@ApiTags('Organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  @ApiOperation({ summary: 'Organizations the caller is an active member of' })
  mine(@CurrentAuth() ctx: AuthContext) {
    return this.organizations.mine(ctx);
  }

  @Get('current')
  @ApiOperation({ summary: 'The active organization of the session' })
  current(@Tenant() ctx: TenantContext) {
    return this.organizations.current(ctx);
  }

  @Patch('current')
  @RequirePermissions(Permission.OrganizationManage)
  @ApiOperation({ summary: 'Update the active organization' })
  update(@Tenant() ctx: TenantContext, @Body() dto: UpdateOrganizationDto) {
    return this.organizations.update(ctx, dto);
  }
}

@Module({
  controllers: [OrganizationsController],
  providers: [OrganizationsService],
})
export class OrganizationsModule {}
