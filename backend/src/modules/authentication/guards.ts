import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import { CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE } from '../../common/auth/cookies';
import { IS_PUBLIC_KEY, PERMISSIONS_KEY } from '../../common/auth/decorators';
import type { PermissionCode } from '../../common/auth/permissions';
import type { AuthenticatedRequest } from '../../common/auth/request-context';
import { ForbiddenError, UnauthenticatedError } from '../../common/errors/domain-errors';
import { SessionService } from './session.service';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function safeEqual(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function cookie(req: AuthenticatedRequest, name: string): string | undefined {
  const cookies = req.cookies as Record<string, string> | undefined;
  return cookies?.[name];
}

/**
 * Global guard #1: resolves the session cookie into an AuthContext.
 * Rejects non-public routes without a valid session.
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const token = cookie(req, SESSION_COOKIE);
    const session = token ? await this.sessions.resolve(token) : null;
    if (session) {
      const permissions = session.organizationId
        ? await this.sessions.permissionsFor(session.userId, session.organizationId)
        : new Set<PermissionCode>();
      // A session whose organization membership was revoked loses its tenant context.
      const organizationId = session.organizationId && permissions.size > 0 ? session.organizationId : null;
      req.auth = {
        userId: session.userId,
        sessionId: session.sessionId,
        email: session.email,
        organizationId,
        permissions,
        ip: req.ip,
      };
      req.sessionCsrfToken = session.csrfToken;
    }
    if (!isPublic && !req.auth) throw new UnauthenticatedError();
    return true;
  }
}

/**
 * Global guard #2: CSRF protection for state-changing requests.
 * - Authenticated requests: X-XSRF-TOKEN must equal the token bound to the server-side session.
 * - Anonymous requests (login): double-submit check, header must equal the XSRF-TOKEN cookie.
 * Combined with SameSite=Lax cookies this blocks cross-site form and fetch submissions.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) return true;
    const header = req.header(CSRF_HEADER);
    const expected = req.auth ? req.sessionCsrfToken : cookie(req, CSRF_COOKIE);
    if (!safeEqual(header, expected)) {
      throw new ForbiddenError('Missing or invalid CSRF token');
    }
    return true;
  }
}

/** Global guard #3: enforces @RequirePermissions within the session's active organization. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionCode[] | undefined>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.auth) throw new UnauthenticatedError();
    if (!req.auth.organizationId) throw new ForbiddenError('No active organization for this session');
    const missing = required.filter((p) => !req.auth!.permissions.has(p));
    if (missing.length > 0) throw new ForbiddenError();
    return true;
  }
}
