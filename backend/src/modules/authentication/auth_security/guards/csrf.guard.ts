import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { ForbiddenError } from '../../../../common/errors/domain-errors';
import { CSRF_COOKIE, CSRF_HEADER } from '../../auth_shared/constants/cookies';
import type { AuthenticatedRequest } from '../../auth_shared/types/auth-context';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function safeEqual(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Global guard: CSRF protection for state-changing requests.
 * - With a session: X-XSRF-TOKEN must equal the token bound to that session.
 * - Without (login, reset, registration): double-submit, header must equal the XSRF-TOKEN cookie.
 * Combined with SameSite=Lax cookies and the Origin check.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) return true;
    const header = req.header(CSRF_HEADER);
    const cookies = req.cookies as Record<string, string> | undefined;
    const expected = req.auth ? req.sessionCsrfToken : cookies?.[CSRF_COOKIE];
    if (!safeEqual(header, expected)) throw new ForbiddenError('Missing or invalid CSRF token');
    return true;
  }
}
