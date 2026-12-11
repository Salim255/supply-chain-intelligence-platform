import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ValidationError } from '../../../../common/errors/domain-errors';
import { AuditService } from '../../../audit/audit.service';
import type { TenantContext } from '../../authz_tenant';
import { SecurityPolicyRepository, SecurityPolicyView } from '../repositories/security-policy.repository';

/** Organization security policy: which roles must use two-step verification. */
@Injectable()
export class SecurityPolicyService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(SecurityPolicyRepository) private readonly policies: SecurityPolicyRepository,
    private readonly audit: AuditService,
  ) {}

  get(ctx: TenantContext): Promise<SecurityPolicyView> {
    return this.policies.get(ctx.organizationId);
  }

  update(ctx: TenantContext, roleCodes: string[]): Promise<SecurityPolicyView> {
    const codes = [...new Set(roleCodes)].sort();
    return this.dataSource.transaction(async (m) => {
      const known = await m.query<Array<{ code: string }>>(
        `SELECT code FROM roles WHERE code = ANY($1::text[]) AND (organization_id IS NULL OR organization_id = $2)`,
        [codes, ctx.organizationId],
      );
      const unknown = codes.filter((c) => !known.some((k) => k.code === c));
      if (unknown.length > 0) throw new ValidationError(`Unknown role(s): ${unknown.join(', ')}`);
      const before = await this.policies.get(ctx.organizationId, m);
      await this.policies.upsert(m, ctx.organizationId, codes, ctx.userId);
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: 'organization.security_policy_updated',
          entityType: 'organization',
          entityId: ctx.organizationId,
          metadata: { before: before.mfaRequiredRoleCodes, after: codes },
          ip: ctx.ip,
        },
        m,
      );
      return this.policies.get(ctx.organizationId, m);
    });
  }
}
