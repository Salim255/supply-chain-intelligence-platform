/**
 * Privilege-escalation rule (pure, framework-free): a user may grant a role only
 * if they already hold every permission that role carries. Organization
 * administrators hold all permissions and can therefore grant every role; a
 * delegated user manager cannot hand out more than they have.
 */
export interface AssignableRole {
  code: string;
  permissions: readonly string[];
}

export function rolesBeyondGrantor(grantorPermissions: ReadonlySet<string>, roles: readonly AssignableRole[]): string[] {
  return roles.filter((role) => role.permissions.some((p) => !grantorPermissions.has(p))).map((r) => r.code);
}
