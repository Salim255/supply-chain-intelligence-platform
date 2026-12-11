import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { allowedOrigins, APP_CONFIG, AppConfig } from '../../../../config/app-config';
import { ForbiddenError } from '../../../../common/errors/domain-errors';
import type { AuthenticatedRequest } from '../../auth_shared/types/auth-context';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return 'invalid';
  }
}

/**
 * Global guard: state-changing requests from a browser must come from an
 * allowed origin (Origin header, or Referer when Origin is absent). Requests
 * without either header come from non-browser clients, which cannot ride on a
 * victim's cookies; they still need the CSRF token.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: Set<string>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const origins = allowedOrigins(config);
    // In development the API's own origin is allowed too (Swagger UI).
    if (config.APP_ENV !== 'production') origins.push(`http://${config.APP_HOST}:${config.APP_PORT}`);
    this.allowed = new Set(origins);
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) return true;
    const origin = req.header('origin') ?? originOf(req.header('referer'));
    if (origin === null || origin === undefined) return true;
    if (!this.allowed.has(origin)) throw new ForbiddenError('Cross-origin request rejected');
    return true;
  }
}
