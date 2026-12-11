import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { AuthenticatedRequest, AuthContext, requireTenant, TenantContext } from './request-context';
import type { PermissionCode } from './permissions';
import { UnauthenticatedError } from '../errors/domain-errors';

export const IS_PUBLIC_KEY = 'scip:isPublic';
export const PERMISSIONS_KEY = 'scip:permissions';
export const SKIP_CSRF_KEY = 'scip:skipCsrf';

/** Route is reachable without a session. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Caller must hold ALL listed permissions in the session's active organization. */
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** Authenticated caller (organization may be null). */
export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  if (!auth) throw new UnauthenticatedError();
  return auth;
});

/** Authenticated caller with an active organization (tenant-specific endpoints). */
export const Tenant = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): TenantContext =>
    requireTenant(ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth),
);
