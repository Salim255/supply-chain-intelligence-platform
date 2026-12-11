import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AuthContext, TenantContext } from '../../../common/auth/request-context';
import { ForbiddenError } from '../../../common/errors/domain-errors';
import { AuditService } from '../../audit/audit.service';
import { UpdatePreferencesDto, UpdateProfileDto } from '../identity.dto';
import { UserPreferenceEntity, UserProfileEntity } from '../persistence/identity.entities';

export interface RoleView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  memberCount: number;
}

@Injectable()
export class RolesService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(ctx: TenantContext): Promise<RoleView[]> {
    const rows = await this.dataSource.query<
      Array<{
        id: string;
        code: string;
        name: string;
        description: string | null;
        is_system: boolean;
        permissions: string[];
        member_count: string;
      }>
    >(
      `SELECT r.id, r.code, r.name, r.description, r.is_system,
              COALESCE((SELECT array_agg(p.code ORDER BY p.code) FROM role_permissions rp
                          JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id), '{}') AS permissions,
              (SELECT COUNT(*) FROM member_roles mr JOIN organization_members m ON m.id = mr.member_id
                WHERE mr.role_id = r.id AND m.organization_id = $1) AS member_count
         FROM roles r
        WHERE r.organization_id IS NULL OR r.organization_id = $1
        ORDER BY r.is_system DESC, r.name`,
      [ctx.organizationId],
    );
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.is_system,
      permissions: r.permissions,
      memberCount: Number(r.member_count),
    }));
  }

  async permissions(): Promise<Array<{ code: string; description: string }>> {
    return this.dataSource.query(`SELECT code, description FROM permissions ORDER BY code`);
  }
}

@Injectable()
export class ProfileService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async get(ctx: AuthContext) {
    const [row] = await this.dataSource.query<
      Array<{
        email: string;
        full_name: string | null;
        job_title: string | null;
        phone: string | null;
        theme: string | null;
        page_size: number | null;
        default_organization_id: string | null;
        password_changed_at: Date;
      }>
    >(
      `SELECT u.email, pr.full_name, pr.job_title, pr.phone, pf.theme, pf.page_size, pf.default_organization_id,
              u.password_changed_at
         FROM users u
         LEFT JOIN user_profiles pr ON pr.user_id = u.id
         LEFT JOIN user_preferences pf ON pf.user_id = u.id
        WHERE u.id = $1`,
      [ctx.userId],
    );
    return {
      email: row.email,
      fullName: row.full_name ?? row.email,
      jobTitle: row.job_title,
      phone: row.phone,
      passwordChangedAt: new Date(row.password_changed_at).toISOString(),
      preferences: {
        theme: row.theme ?? 'system',
        pageSize: row.page_size ?? 25,
        defaultOrganizationId: row.default_organization_id,
      },
    };
  }

  async updateProfile(ctx: AuthContext, dto: UpdateProfileDto) {
    await this.dataSource.transaction(async (manager) => {
      const existing = await manager.findOne(UserProfileEntity, { where: { userId: ctx.userId } });
      const next = {
        userId: ctx.userId,
        fullName: dto.fullName?.trim() ?? existing?.fullName ?? ctx.email,
        jobTitle: dto.jobTitle !== undefined ? dto.jobTitle.trim() || null : (existing?.jobTitle ?? null),
        phone: dto.phone !== undefined ? dto.phone.trim() || null : (existing?.phone ?? null),
      };
      await manager.upsert(UserProfileEntity, next, ['userId']);
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: 'profile.updated',
          entityType: 'user',
          entityId: ctx.userId,
          ip: ctx.ip,
        },
        manager,
      );
    });
    return this.get(ctx);
  }

  async updatePreferences(ctx: AuthContext, dto: UpdatePreferencesDto) {
    if (dto.defaultOrganizationId) {
      const rows = await this.dataSource.query(
        `SELECT 1 FROM organization_members WHERE user_id = $1 AND organization_id = $2 AND status = 'active'`,
        [ctx.userId, dto.defaultOrganizationId],
      );
      if (rows.length === 0) throw new ForbiddenError('You are not an active member of this organization');
    }
    const existing = await this.dataSource.manager.findOne(UserPreferenceEntity, {
      where: { userId: ctx.userId },
    });
    await this.dataSource.manager.upsert(
      UserPreferenceEntity,
      {
        userId: ctx.userId,
        theme: dto.theme ?? existing?.theme ?? 'system',
        pageSize: dto.pageSize ?? existing?.pageSize ?? 25,
        defaultOrganizationId: dto.defaultOrganizationId ?? existing?.defaultOrganizationId ?? null,
      },
      ['userId'],
    );
    return this.get(ctx);
  }
}
