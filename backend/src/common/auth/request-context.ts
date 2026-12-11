import type { Request } from 'express';
import { ForbiddenError, UnauthenticatedError } from '../errors/domain-errors';
import type { PermissionCode } from './permissions';

/**
 * The authenticated caller, resolved from the session cookie on every
 * request. Application services receive this object explicitly so that
 * organization isolation is enforced in the service and query layer,
 * not only in controllers.
 */
export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  /** Active organization of the session, or null when the user has no active membership. */
  organizationId: string | null;
  permissions: ReadonlySet<PermissionCode>;
  ip?: string;
}

/** An AuthContext guaranteed to carry an organization: required by all tenant-specific operations. */
export interface TenantContext extends AuthContext {
  organizationId: string;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
  /** CSRF token bound to the resolved session (server-side only). */
  sessionCsrfToken?: string;
}

export function requireTenant(ctx: AuthContext | undefined): TenantContext {
  if (!ctx) throw new UnauthenticatedError();
  if (!ctx.organizationId) throw new ForbiddenError('No active organization for this session');
  return ctx as TenantContext;
}
