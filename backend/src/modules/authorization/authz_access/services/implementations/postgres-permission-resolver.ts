import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { PermissionCode } from '../../../authz_permissions';
import type { MembershipAccess, PermissionResolver } from '../interfaces/permission-resolver.interface';

@Injectable()
export class PostgresPermissionResolver implements PermissionResolver {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async resolve(userId: string, organizationId: string): Promise<MembershipAccess> {
    const rows = await this.dataSource.query<Array<{ codes: PermissionCode[] | null; mfa_required: boolean }>>(
      `WITH member AS (
         SELECT m.id
           FROM organization_members m
           JOIN organizations o ON o.id = m.organization_id AND o.status = 'active'
          WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'
       ), member_role_codes AS (
         SELECT r.id, r.code FROM member_roles mr JOIN roles r ON r.id = mr.role_id
          WHERE mr.member_id = (SELECT id FROM member)
       )
       SELECT
         (SELECT array_agg(DISTINCT p.code)
            FROM member_role_codes mrc
            JOIN role_permissions rp ON rp.role_id = mrc.id
            JOIN permissions p ON p.id = rp.permission_id) AS codes,
         EXISTS (
           SELECT 1 FROM security_policies sp
            WHERE sp.organization_id = $2
              AND sp.mfa_required_role_codes && ARRAY(SELECT code FROM member_role_codes)::text[]
         ) AS mfa_required`,
      [userId, organizationId],
    );
    const row = rows[0];
    return { permissions: new Set(row?.codes ?? []), mfaRequiredByPolicy: row?.mfa_required ?? false };
  }
}
