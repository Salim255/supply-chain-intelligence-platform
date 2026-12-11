import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ForbiddenError, ValidationError } from '../../../../../common/errors/domain-errors';
import { rolesBeyondGrantor } from '../../policies/role-assignment.policy';
import type { ResolvedRole, RoleAssignmentGuard } from '../interfaces/role-assignment-guard.interface';

@Injectable()
export class RoleAssignmentGuardService implements RoleAssignmentGuard {
  async resolveGrantable(
    manager: EntityManager,
    organizationId: string,
    roleCodes: readonly string[],
    grantorPermissions: ReadonlySet<string>,
  ): Promise<ResolvedRole[]> {
    const codes = [...new Set(roleCodes)];
    if (codes.length === 0) throw new ValidationError('At least one role is required');
    const roles = await manager.query<ResolvedRole[]>(
      `SELECT r.id, r.code,
              COALESCE(array_agg(p.code) FILTER (WHERE p.code IS NOT NULL), '{}') AS permissions
         FROM roles r
         LEFT JOIN role_permissions rp ON rp.role_id = r.id
         LEFT JOIN permissions p ON p.id = rp.permission_id
        WHERE r.code = ANY($1::text[]) AND (r.organization_id IS NULL OR r.organization_id = $2)
        GROUP BY r.id`,
      [codes, organizationId],
    );
    const unknown = codes.filter((c) => !roles.some((r) => r.code === c));
    if (unknown.length > 0) throw new ValidationError(`Unknown role(s): ${unknown.join(', ')}`);
    const beyond = rolesBeyondGrantor(grantorPermissions, roles);
    if (beyond.length > 0) {
      throw new ForbiddenError(`You cannot grant roles with permissions you do not hold: ${beyond.join(', ')}`);
    }
    return roles;
  }
}
