import { Controller, Get, Global, Module, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../common/auth/decorators';
import { Permission } from '../../common/auth/permissions';
import type { TenantContext } from '../../common/auth/request-context';
import { AuditQueryDto } from './audit.dto';
import { AuditService } from './audit.service';

@ApiTags('Audit events')
@Controller('audit-events')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({ summary: 'List audit events of the active organization (newest first)' })
  @RequirePermissions(Permission.AuditRead)
  list(@Tenant() ctx: TenantContext, @Query() query: AuditQueryDto) {
    return this.audit.list(ctx.organizationId, query);
  }
}

@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
