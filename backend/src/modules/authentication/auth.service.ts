import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import type { AuthContext } from '../../common/auth/request-context';
import {
  BusinessRuleError,
  ForbiddenError,
  UnauthenticatedError,
  ValidationError,
} from '../../common/errors/domain-errors';
import { AuditService } from '../audit/audit.service';
import { PASSWORD_HASHER, PasswordHasher } from '../identity/application/password-hasher';
import { normalizeEmail, passwordPolicyViolations } from '../identity/domain/password-policy';
import { UserEntity } from '../identity/persistence/identity.entities';
import { returningRows } from '../../common/persistence/query-result';
import type { CurrentUserView } from './auth.dto';
import { IssuedSession, SessionService } from './session.service';

/** Deliberately generic: never reveal whether the email exists, the password was wrong or the account is locked. */
export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export interface LoginInput {
  email: string;
  password: string;
  remember: boolean;
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginInput): Promise<IssuedSession> {
    const email = normalizeEmail(input.email);
    const user = await this.dataSource
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email })
      .getOne();

    if (!user) {
      await this.hasher.verifyDummy(input.password);
      await this.audit.record({ action: 'auth.login_failed', summary: 'Unknown account', ip: input.ip });
      throw new UnauthenticatedError(INVALID_CREDENTIALS_MESSAGE);
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      await this.hasher.verifyDummy(input.password);
      await this.audit.record({
        action: 'auth.login_rejected_locked',
        actorUserId: user.id,
        entityType: 'user',
        entityId: user.id,
        ip: input.ip,
      });
      throw new UnauthenticatedError(INVALID_CREDENTIALS_MESSAGE);
    }

    const valid = await this.hasher.verify(user.passwordHash, input.password);
    if (!valid) {
      await this.registerFailedAttempt(user, input.ip);
      throw new UnauthenticatedError(INVALID_CREDENTIALS_MESSAGE);
    }

    if (user.status !== 'active') {
      await this.audit.record({
        action: 'auth.login_rejected_disabled',
        actorUserId: user.id,
        entityType: 'user',
        entityId: user.id,
        ip: input.ip,
      });
      throw new UnauthenticatedError(INVALID_CREDENTIALS_MESSAGE);
    }

    return this.dataSource.transaction(async (manager) => {
      await manager.update(
        UserEntity,
        { id: user.id },
        { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
      );
      const organizationId = await this.defaultOrganization(user.id);
      const session = await this.sessions.create(manager, {
        userId: user.id,
        organizationId,
        remember: input.remember,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      await this.audit.record(
        {
          action: 'auth.login',
          organizationId,
          actorUserId: user.id,
          entityType: 'session',
          entityId: session.sessionId,
          metadata: { remember: input.remember },
          ip: input.ip,
        },
        manager,
      );
      return session;
    });
  }

  private async registerFailedAttempt(user: UserEntity, ip?: string): Promise<void> {
    const max = this.config.LOGIN_MAX_FAILED_ATTEMPTS;
    // Atomic increment; lock and reset the counter when the threshold is reached.
    const result: unknown = await this.dataSource.query(
      `UPDATE users
          SET failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END,
              locked_until = CASE WHEN failed_login_count + 1 >= $2
                                  THEN now() + make_interval(mins => $3) ELSE locked_until END
        WHERE id = $1
        RETURNING failed_login_count, locked_until`,
      [user.id, max, this.config.LOGIN_LOCK_MINUTES],
    );
    const rows = returningRows<{ failed_login_count: number; locked_until: Date | null }>(result);
    const lockedNow = rows[0]?.locked_until && new Date(rows[0].locked_until).getTime() > Date.now();
    await this.audit.record({
      action: lockedNow ? 'auth.account_locked' : 'auth.login_failed',
      actorUserId: user.id,
      entityType: 'user',
      entityId: user.id,
      ip,
    });
  }

  /** Preferred organization if still an active membership, otherwise the oldest active membership. */
  private async defaultOrganization(userId: string): Promise<string | null> {
    const rows = await this.dataSource.query<Array<{ organization_id: string }>>(
      `SELECT m.organization_id
         FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id AND o.status = 'active'
         LEFT JOIN user_preferences p ON p.user_id = m.user_id
        WHERE m.user_id = $1 AND m.status = 'active'
        ORDER BY (m.organization_id = p.default_organization_id) DESC NULLS LAST, m.created_at ASC
        LIMIT 1`,
      [userId],
    );
    return rows[0]?.organization_id ?? null;
  }

  async logout(ctx: AuthContext): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.sessions.revoke(ctx.sessionId, manager);
      await this.audit.record(
        {
          action: 'auth.logout',
          organizationId: ctx.organizationId,
          actorUserId: ctx.userId,
          entityType: 'session',
          entityId: ctx.sessionId,
          ip: ctx.ip,
        },
        manager,
      );
    });
  }

  async changePassword(ctx: AuthContext, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.dataSource
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.id = :id', { id: ctx.userId })
      .getOneOrFail();
    if (!(await this.hasher.verify(user.passwordHash, currentPassword))) {
      throw new ValidationError('The current password is incorrect');
    }
    const problems = passwordPolicyViolations(newPassword, user.email);
    if (problems.length > 0) throw new ValidationError(problems.join('. '), { problems });
    if (await this.hasher.verify(user.passwordHash, newPassword)) {
      throw new BusinessRuleError('The new password must differ from the current password');
    }
    const hash = await this.hasher.hash(newPassword);
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        UserEntity,
        { id: user.id },
        { passwordHash: hash, passwordChangedAt: new Date() },
      );
      // Sign out every other device; keep the current session.
      await this.sessions.revokeAllForUser(user.id, manager, ctx.sessionId);
      await this.audit.record(
        {
          action: 'auth.password_changed',
          organizationId: ctx.organizationId,
          actorUserId: user.id,
          entityType: 'user',
          entityId: user.id,
          ip: ctx.ip,
        },
        manager,
      );
    });
    this.logger.log(`Password changed for user ${user.id}`);
  }

  async switchOrganization(ctx: AuthContext, organizationId: string): Promise<void> {
    const permissions = await this.sessions.permissionsFor(ctx.userId, organizationId);
    if (permissions.size === 0) throw new ForbiddenError('You are not an active member of this organization');
    await this.sessions.setOrganization(ctx.sessionId, organizationId);
    await this.audit.record({
      action: 'auth.organization_switched',
      organizationId,
      actorUserId: ctx.userId,
      entityType: 'session',
      entityId: ctx.sessionId,
      ip: ctx.ip,
    });
  }

  async currentUser(userId: string, sessionId: string): Promise<CurrentUserView> {
    const [user] = await this.dataSource.query<
      Array<{
        id: string;
        email: string;
        full_name: string | null;
        job_title: string | null;
        phone: string | null;
        last_login_at: Date | null;
        theme: 'light' | 'dark' | 'system' | null;
        page_size: number | null;
      }>
    >(
      `SELECT u.id, u.email, pr.full_name, pr.job_title, pr.phone, u.last_login_at, pf.theme, pf.page_size
         FROM users u
         LEFT JOIN user_profiles pr ON pr.user_id = u.id
         LEFT JOIN user_preferences pf ON pf.user_id = u.id
        WHERE u.id = $1`,
      [userId],
    );
    if (!user) throw new UnauthenticatedError();
    const [session] = await this.dataSource.query<
      Array<{ organization_id: string | null; expires_at: Date; remember: boolean }>
    >(`SELECT organization_id, expires_at, remember FROM sessions WHERE id = $1`, [sessionId]);

    const orgRows = await this.dataSource.query<
      Array<{
        id: string;
        code: string;
        name: string;
        base_currency: string;
        is_synthetic: boolean;
        roles: string[];
      }>
    >(
      `SELECT o.id, o.code, o.name, o.base_currency, o.is_synthetic,
              COALESCE(array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles
         FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id AND o.status = 'active'
         LEFT JOIN member_roles mr ON mr.member_id = m.id
         LEFT JOIN roles r ON r.id = mr.role_id
        WHERE m.user_id = $1 AND m.status = 'active'
        GROUP BY o.id
        ORDER BY o.name`,
      [userId],
    );
    const active = orgRows.find((o) => o.id === session?.organization_id) ?? null;
    const permissions = active ? [...(await this.sessions.permissionsFor(userId, active.id))].sort() : [];
    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name ?? user.email,
        jobTitle: user.job_title,
        phone: user.phone,
        lastLoginAt: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
      },
      organizations: orgRows.map((o) => ({
        id: o.id,
        code: o.code,
        name: o.name,
        baseCurrency: o.base_currency,
        roles: o.roles,
      })),
      activeOrganization: active
        ? {
            id: active.id,
            code: active.code,
            name: active.name,
            baseCurrency: active.base_currency,
            isSynthetic: active.is_synthetic,
          }
        : null,
      permissions,
      preferences: { theme: user.theme ?? 'system', pageSize: user.page_size ?? 25 },
      session: {
        expiresAt: session ? new Date(session.expires_at).toISOString() : new Date().toISOString(),
        remember: session?.remember ?? false,
      },
    };
  }
}
