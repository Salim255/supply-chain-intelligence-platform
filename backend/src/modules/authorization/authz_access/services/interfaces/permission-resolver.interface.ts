import type { PermissionCode } from '../../../authz_permissions';

export interface MembershipAccess {
  permissions: Set<PermissionCode>;
  /** The organization's security policy requires MFA for one of the member's roles. */
  mfaRequiredByPolicy: boolean;
}

/** Effective permissions of a user in an organization (active membership in an active organization only). */
export interface PermissionResolver {
  resolve(userId: string, organizationId: string): Promise<MembershipAccess>;
}

export const PERMISSION_RESOLVER = Symbol('PERMISSION_RESOLVER');
