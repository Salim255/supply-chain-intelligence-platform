import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { SystemRole } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { BusinessRuleError, NotFoundError, ValidationError } from '../../../common/errors/domain-errors';
import { likePattern, Page, pageOffset, toPage } from '../../../common/pagination/pagination';
import { AuditService } from '../../audit/audit.service';
import { passwordPolicyViolations } from '../domain/password-policy';
import { CreateUserDto, UserListQueryDto, UserView } from '../identity.dto';
import { MemberRoleEntity, OrganizationMemberEntity, UserEntity } from '../persistence/identity.entities';
import { PASSWORD_HASHER, PasswordHasher } from './password-hasher';
import { provisionUser, resolveRoles } from './user-provisioning';

interface UserRow {
  id: string;
  email: string;
  full_name: string | null;
  job_title: string | null;
  account_status: 'active' | 'disabled';
  membership_status: 'active' | 'inactive';
  member_id: string;
  roles: string[];
  last_login_at: Date | null;
  locked_until: Date | null;
  created_at: Date;
}

const USER_SELECT = `
  SELECT u.id, u.email, pr.full_name, pr.job_title, u.status AS account_status, m.status AS membership_status,
         m.id AS member_id, u.last_login_at, u.locked_until, u.created_at,
         COALESCE(array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles
    FROM organization_members m
    JOIN users u ON u.id = m.user_id
    LEFT JOIN user_profiles pr ON pr.user_id = u.id
    LEFT JOIN member_roles mr ON mr.member_id = m.id
    LEFT JOIN roles r ON r.id = mr.role_id`;

function toView(r: UserRow): UserView {
  return {
    id: r.id,
    email: r.email,
    fullName: r.full_name ?? r.email,
    jobTitle: r.job_title,
    accountStatus: r.account_status,
    membershipStatus: r.membership_status,
    roles: r.roles,
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
    lockedUntil:
      r.locked_until && new Date(r.locked_until).getTime() > Date.now()
        ? new Date(r.locked_until).toISOString()
        : null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

/** Administration of users within the caller's active organization. */
@Injectable()
export class UsersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: TenantContext, query: UserListQueryDto): Promise<Page<UserView>> {
    const params: unknown[] = [ctx.organizationId];
    let where = 'WHERE m.organization_id = $1';
    if (query.status) {
      params.push(query.status);
      where += ` AND u.status = $${params.length}`;
    }
    if (query.search) {
      params.push(likePattern(query.search));
      where += ` AND (u.email ILIKE $${params.length} OR pr.full_name ILIKE $${params.length})`;
    }
    const [{ count }] = await this.dataSource.query<Array<{ count: string }>>(
      `SELECT COUNT(*) AS count FROM organization_members m JOIN users u ON u.id = m.user_id
         LEFT JOIN user_profiles pr ON pr.user_id = u.id ${where}`,
      params,
    );
    const rows = await this.dataSource.query<UserRow[]>(
      `${USER_SELECT} ${where} GROUP BY u.id, pr.user_id, m.id ORDER BY lower(COALESCE(pr.full_name, u.email))
       LIMIT ${query.pageSize} OFFSET ${pageOffset(query)}`,
      params,
    );
    return toPage(rows.map(toView), Number(count), query);
  }

  async get(
    ctx: TenantContext,
    userId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<UserView> {
    const rows = await manager.query<UserRow[]>(
      `${USER_SELECT} WHERE m.organization_id = $1 AND u.id = $2 GROUP BY u.id, pr.user_id, m.id`,
      [ctx.organizationId, userId],
    );
    if (!rows[0]) throw new NotFoundError('User');
    return toView(rows[0]);
  }

  async create(ctx: TenantContext, dto: CreateUserDto): Promise<UserView> {
    return this.dataSource.transaction(async (manager) => {
      const result = await provisionUser(manager, this.hasher, {
        organizationId: ctx.organizationId,
        email: dto.email,
        fullName: dto.fullName,
        jobTitle: dto.jobTitle,
        password: dto.password,
        roleCodes: dto.roleCodes,
        assignedBy: ctx.userId,
      });
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: result.createdAccount ? 'user.created' : 'user.added_to_organization',
          entityType: 'user',
          entityId: result.userId,
          summary: `${dto.email.toLowerCase()} with roles ${dto.roleCodes.join(', ')}`,
          ip: ctx.ip,
        },
        manager,
      );
      return this.get(ctx, result.userId, manager);
    });
  }

  /** Activate or disable the user account itself (blocks login everywhere). */
  async updateAccountStatus(
    ctx: TenantContext,
    userId: string,
    status: 'active' | 'disabled',
  ): Promise<UserView> {
    if (userId === ctx.userId && status === 'disabled') {
      throw new BusinessRuleError('You cannot disable your own account');
    }
    return this.dataSource.transaction(async (manager) => {
      await this.get(ctx, userId, manager);
      const [{ other }] = await manager.query<Array<{ other: string }>>(
        `SELECT COUNT(*) AS other FROM organization_members
          WHERE user_id = $1 AND organization_id <> $2 AND status = 'active'`,
        [userId, ctx.organizationId],
      );
      if (Number(other) > 0) {
        throw new BusinessRuleError(
          'This account belongs to other organizations; deactivate the membership in this organization instead',
        );
      }
      if (status === 'disabled') await this.assertNotLastAdministrator(manager, ctx.organizationId, userId);
      await manager.update(
        UserEntity,
        { id: userId },
        status === 'active' ? { status, failedLoginCount: 0, lockedUntil: null } : { status },
      );
      if (status === 'disabled') {
        await manager.query(
          `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: status === 'active' ? 'user.activated' : 'user.disabled',
          entityType: 'user',
          entityId: userId,
          ip: ctx.ip,
        },
        manager,
      );
      return this.get(ctx, userId, manager);
    });
  }

  /** Activate or deactivate the user's membership of the active organization only. */
  async updateMembershipStatus(
    ctx: TenantContext,
    userId: string,
    status: 'active' | 'inactive',
  ): Promise<UserView> {
    if (userId === ctx.userId && status === 'inactive') {
      throw new BusinessRuleError('You cannot deactivate your own membership');
    }
    return this.dataSource.transaction(async (manager) => {
      await this.get(ctx, userId, manager);
      if (status === 'inactive') await this.assertNotLastAdministrator(manager, ctx.organizationId, userId);
      await manager.update(
        OrganizationMemberEntity,
        { organizationId: ctx.organizationId, userId },
        { status },
      );
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: status === 'active' ? 'membership.activated' : 'membership.deactivated',
          entityType: 'user',
          entityId: userId,
          ip: ctx.ip,
        },
        manager,
      );
      return this.get(ctx, userId, manager);
    });
  }

  async assignRoles(ctx: TenantContext, userId: string, roleCodes: string[]): Promise<UserView> {
    return this.dataSource.transaction(async (manager) => {
      const user = await this.get(ctx, userId, manager);
      const roles = await resolveRoles(manager, ctx.organizationId, roleCodes);
      const member = await manager.findOneOrFail(OrganizationMemberEntity, {
        where: { organizationId: ctx.organizationId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      const keepsAdmin = roles.some((r) => r.code === SystemRole.OrganizationAdministrator);
      if (!keepsAdmin && user.roles.includes(SystemRole.OrganizationAdministrator)) {
        await this.assertNotLastAdministrator(manager, ctx.organizationId, userId);
      }
      await manager.delete(MemberRoleEntity, { memberId: member.id });
      await manager.insert(
        MemberRoleEntity,
        roles.map((r) => ({ memberId: member.id, roleId: r.id, assignedBy: ctx.userId })),
      );
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: 'user.roles_assigned',
          entityType: 'user',
          entityId: userId,
          summary: `Roles: ${roles.map((r) => r.code).join(', ')}`,
          metadata: { before: user.roles, after: roles.map((r) => r.code) },
          ip: ctx.ip,
        },
        manager,
      );
      return this.get(ctx, userId, manager);
    });
  }

  /** Administrator sets a new password for a member; all of that user's sessions are revoked. */
  async resetPassword(ctx: TenantContext, userId: string, newPassword: string): Promise<void> {
    const user = await this.get(ctx, userId);
    const problems = passwordPolicyViolations(newPassword, user.email);
    if (problems.length > 0) throw new ValidationError(problems.join('. '), { problems });
    const hash = await this.hasher.hash(newPassword);
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        UserEntity,
        { id: userId },
        { passwordHash: hash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
      );
      await manager.query(
        `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      await this.audit.record(
        {
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          action: 'user.password_reset',
          entityType: 'user',
          entityId: userId,
          ip: ctx.ip,
        },
        manager,
      );
    });
  }

  /** Every organization must keep at least one active administrator. */
  private async assertNotLastAdministrator(
    manager: EntityManager,
    organizationId: string,
    userId: string,
  ): Promise<void> {
    const [{ others }] = await manager.query<Array<{ others: string }>>(
      `SELECT COUNT(*) AS others
         FROM organization_members m
         JOIN users u ON u.id = m.user_id AND u.status = 'active'
         JOIN member_roles mr ON mr.member_id = m.id
         JOIN roles r ON r.id = mr.role_id AND r.code = $3
        WHERE m.organization_id = $1 AND m.status = 'active' AND m.user_id <> $2`,
      [organizationId, userId, SystemRole.OrganizationAdministrator],
    );
    if (Number(others) === 0) {
      throw new BusinessRuleError('The organization must keep at least one active administrator');
    }
  }
}
