import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

export interface SecurityPolicyView {
  mfaRequiredRoleCodes: string[];
  updatedAt: string | null;
}

@Injectable()
export class SecurityPolicyRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async get(organizationId: string, manager: EntityManager = this.dataSource.manager): Promise<SecurityPolicyView> {
    const rows = await manager.query<Array<{ mfa_required_role_codes: string[]; updated_at: Date }>>(
      `SELECT mfa_required_role_codes, updated_at FROM security_policies WHERE organization_id = $1`,
      [organizationId],
    );
    const row = rows[0];
    return {
      mfaRequiredRoleCodes: row?.mfa_required_role_codes ?? [],
      updatedAt: row ? new Date(row.updated_at).toISOString() : null,
    };
  }

  async upsert(manager: EntityManager, organizationId: string, roleCodes: string[], userId: string): Promise<void> {
    await manager.query(
      `INSERT INTO security_policies (organization_id, mfa_required_role_codes, updated_by)
       VALUES ($1, $2::text[], $3)
       ON CONFLICT (organization_id) DO UPDATE
          SET mfa_required_role_codes = EXCLUDED.mfa_required_role_codes,
              updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [organizationId, roleCodes, userId],
    );
  }
}
