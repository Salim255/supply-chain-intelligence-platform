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
  /** 'mfa' when a second factor was verified for this session. */
  assurance: 'password' | 'mfa';
  /** Last password (or second-factor) confirmation; gates sensitive account operations. */
  reauthenticatedAt: Date;
  /** Signed in with a password that no longer meets the policy: business APIs are blocked. */
  passwordChangeRequired: boolean;
  /** The organization requires MFA for one of the user's roles and the user has not enrolled. */
  mfaEnrollmentRequired: boolean;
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
