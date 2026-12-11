import { CanActivate, ExecutionContext, Inject, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ForbiddenError, UnauthenticatedError } from '../../../../common/errors/domain-errors';
import { redactUrl } from '../../../../common/logging/redaction';
import type { PermissionCode } from '../../authz_permissions';
import {
  AUTHENTICATED_ONLY_KEY,
  IS_PUBLIC_KEY,
  MfaEnrollmentRequiredError,
  PasswordChangeRequiredError,
  PERMISSIONS_KEY,
} from '../../authz_shared';
import type { AuthenticatedRequest } from '../../authz_tenant';
import {
  SECURITY_EVENT_RECORDER,
  type SecurityEventRecorder,
} from '../../../authentication/auth_shared/contracts/security-event-recorder.contract';

/**
 * Global guard (runs after session resolution, origin and CSRF checks).
 * Deny-by-default: a route that declares neither @Public, @Authenticated nor
 * @RequirePermissions is refused, so forgetting a decorator fails closed.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  private readonly logger = new Logger(AccessGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Inject(SECURITY_EVENT_RECORDER) private readonly events: SecurityEventRecorder,
  ) {}

  private meta<T>(key: string, context: ExecutionContext): T | undefined {
    return this.reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    if (this.meta<boolean>(IS_PUBLIC_KEY, context)) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = req.auth;
    if (!auth) throw new UnauthenticatedError();
    if (this.meta<boolean>(AUTHENTICATED_ONLY_KEY, context)) return true;

    const required = this.meta<PermissionCode[]>(PERMISSIONS_KEY, context);
    if (!required || required.length === 0) {
      this.logger.error(`Route ${req.method} ${redactUrl(req.originalUrl)} declares no access rule; denied`);
      throw new ForbiddenError();
    }
    if (!auth.organizationId) throw new ForbiddenError('No active organization for this session');
    // Restricted sessions may only use account and authentication endpoints.
    if (auth.passwordChangeRequired) throw new PasswordChangeRequiredError();
    if (auth.mfaEnrollmentRequired) throw new MfaEnrollmentRequiredError();

    const missing = required.filter((p) => !auth.permissions.has(p));
    if (missing.length === 0) return true;
    await this.events.record({
      type: 'authorization_denied',
      userId: auth.userId,
      organizationId: auth.organizationId,
      sessionId: auth.sessionId,
      ip: auth.ip,
      summary: `${req.method} ${redactUrl(req.route ? String((req.route as { path?: string }).path) : req.path)}`,
      metadata: { missing: missing.join(',') },
    });
    throw new ForbiddenError();
  }
}
