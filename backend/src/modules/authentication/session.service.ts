import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { APP_CONFIG, AppConfig } from '../../config/app-config';
import type { PermissionCode } from '../../common/auth/permissions';
import { SessionEntity } from './persistence/session.entity';

export interface IssuedSession {
  /** Raw opaque token: returned to the caller once, to be placed in the HttpOnly cookie. Never stored. */
  token: string;
  csrfToken: string;
  sessionId: string;
  userId: string;
  expiresAt: Date;
  remember: boolean;
}

export interface ResolvedSession {
  sessionId: string;
  userId: string;
  email: string;
  organizationId: string | null;
  csrfToken: string;
  expiresAt: Date;
}

/** Only refresh last_seen_at at most once per minute to avoid a write per request. */
const LAST_SEEN_RESOLUTION_MS = 60_000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

@Injectable()
export class SessionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  ttlSeconds(remember: boolean): number {
    return remember ? this.config.SESSION_REMEMBER_TTL_SECONDS : this.config.SESSION_TTL_SECONDS;
  }

  async create(
    manager: EntityManager,
    input: {
      userId: string;
      organizationId: string | null;
      remember: boolean;
      ip?: string;
      userAgent?: string;
    },
  ): Promise<IssuedSession> {
    const token = generateToken();
    const csrfToken = generateToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.ttlSeconds(input.remember) * 1000);
    const inserted = await manager.insert(SessionEntity, {
      userId: input.userId,
      tokenHash: hashToken(token),
      csrfToken,
      organizationId: input.organizationId,
      remember: input.remember,
      lastSeenAt: now,
      expiresAt,
      ip: input.ip?.slice(0, 64) ?? null,
      userAgent: input.userAgent?.slice(0, 300) ?? null,
    });
    const sessionId = (inserted.identifiers[0] as { id: string }).id;
    return { token, csrfToken, sessionId, userId: input.userId, expiresAt, remember: input.remember };
  }

  /**
   * Resolve a raw cookie token to a live session. Returns null when the token
   * is unknown, revoked, expired, or the user account is disabled.
   */
  async resolve(token: string): Promise<ResolvedSession | null> {
    if (!token || token.length > 128) return null;
    const row = await this.dataSource.query<
      Array<{
        id: string;
        user_id: string;
        email: string;
        organization_id: string | null;
        csrf_token: string;
        expires_at: Date;
        last_seen_at: Date;
      }>
    >(
      `SELECT s.id, s.user_id, u.email, s.organization_id, s.csrf_token, s.expires_at, s.last_seen_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
          AND u.status = 'active'`,
      [hashToken(token)],
    );
    const s = row[0];
    if (!s) return null;
    if (Date.now() - new Date(s.last_seen_at).getTime() > LAST_SEEN_RESOLUTION_MS) {
      await this.dataSource.query(`UPDATE sessions SET last_seen_at = now() WHERE id = $1`, [s.id]);
    }
    return {
      sessionId: s.id,
      userId: s.user_id,
      email: s.email,
      organizationId: s.organization_id,
      csrfToken: s.csrf_token,
      expiresAt: new Date(s.expires_at),
    };
  }

  /** Effective permissions of a user in an organization (active membership in an active organization only). */
  async permissionsFor(userId: string, organizationId: string): Promise<Set<PermissionCode>> {
    const rows = await this.dataSource.query<Array<{ code: PermissionCode }>>(
      `SELECT DISTINCT p.code
         FROM organization_members m
         JOIN organizations o ON o.id = m.organization_id AND o.status = 'active'
         JOIN member_roles mr ON mr.member_id = m.id
         JOIN role_permissions rp ON rp.role_id = mr.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active'`,
      [userId, organizationId],
    );
    return new Set(rows.map((r) => r.code));
  }

  async revoke(sessionId: string, manager: EntityManager = this.dataSource.manager): Promise<void> {
    await manager.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [
      sessionId,
    ]);
  }

  /** Revoke every session of a user, optionally keeping one (e.g. after a password change). */
  async revokeAllForUser(userId: string, manager: EntityManager, exceptSessionId?: string): Promise<void> {
    await manager.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2::uuid)`,
      [userId, exceptSessionId ?? null],
    );
  }

  async setOrganization(sessionId: string, organizationId: string): Promise<void> {
    await this.dataSource.query(`UPDATE sessions SET organization_id = $2 WHERE id = $1`, [
      sessionId,
      organizationId,
    ]);
  }

  /** Housekeeping: delete sessions that expired or were revoked more than a day ago. */
  async purgeExpired(): Promise<number> {
    const result = await this.dataSource.query<[unknown, number]>(
      `DELETE FROM sessions
        WHERE expires_at < now() - interval '1 day' OR revoked_at < now() - interval '1 day'`,
    );
    return result[1] ?? 0;
  }
}
