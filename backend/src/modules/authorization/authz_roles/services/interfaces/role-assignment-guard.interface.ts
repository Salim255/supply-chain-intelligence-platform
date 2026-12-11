import type { EntityManager } from 'typeorm';

export interface ResolvedRole {
  id: string;
  code: string;
  permissions: string[];
}

/** Resolves role codes of an organization and refuses grants beyond the grantor's own permissions. */
export interface RoleAssignmentGuard {
  resolveGrantable(
    manager: EntityManager,
    organizationId: string,
    roleCodes: readonly string[],
    grantorPermissions: ReadonlySet<string>,
  ): Promise<ResolvedRole[]>;
}

export const ROLE_ASSIGNMENT_GUARD = Symbol('ROLE_ASSIGNMENT_GUARD');
