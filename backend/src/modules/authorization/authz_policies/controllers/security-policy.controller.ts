import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../authz_access/decorators/access.decorators';
import { Permission } from '../../authz_permissions';
import type { TenantContext } from '../../authz_tenant';
import { UpdateSecurityPolicyDto } from '../dto/security-policy.dto';
import { SecurityPolicyService } from '../services/security-policy.service';

@ApiTags('Organization security policy')
@Controller()
@RequirePermissions(Permission.OrganizationManage)
export class SecurityPolicyController {
  constructor(private readonly policies: SecurityPolicyService) {}

  @Get()
  @ApiOperation({ summary: 'Security policy of the active organization' })
  get(@Tenant() ctx: TenantContext) {
    return this.policies.get(ctx);
  }

  @Put()
  @ApiOperation({ summary: 'Require two-step verification for members holding the listed roles' })
  update(@Tenant() ctx: TenantContext, @Body() dto: UpdateSecurityPolicyDto) {
    return this.policies.update(ctx, dto.mfaRequiredRoleCodes);
  }
}
