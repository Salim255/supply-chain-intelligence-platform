import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '../../authz_permissions';
import { AUTHENTICATED_ONLY_KEY, IS_PUBLIC_KEY, PERMISSIONS_KEY } from '../../authz_shared';
import { AuthContext, AuthenticatedRequest, requireTenant, TenantContext } from '../../authz_tenant';
import { UnauthenticatedError } from '../../../../common/errors/domain-errors';

/**
 * Access is deny-by-default: every route must carry exactly one of
 * @Public(), @Authenticated() or @RequirePermissions(...). The access guard
 * rejects routes that declare none.
 */

/** Reachable without a session. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Any signed-in user, independent of organization permissions (own profile, own sessions). */
export const Authenticated = () => SetMetadata(AUTHENTICATED_ONLY_KEY, true);

/** Caller must hold ALL listed permissions in the session's active organization. */
export const RequirePermissions = (...permissions: PermissionCode[]) => SetMetadata(PERMISSIONS_KEY, permissions);

/** Authenticated caller (organization may be null). */
export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  if (!auth) throw new UnauthenticatedError();
  return auth;
});

/** Authenticated caller with an active organization (tenant-specific endpoints). */
export const Tenant = createParamDecorator((_: unknown, ctx: ExecutionContext): TenantContext =>
  requireTenant(ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth),
);
