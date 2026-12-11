export type { AuthContext, AuthenticatedRequest, TenantContext } from '../../../../common/auth/request-context';

/** How strongly the session was authenticated. */
export type AssuranceLevel = 'password' | 'mfa';
