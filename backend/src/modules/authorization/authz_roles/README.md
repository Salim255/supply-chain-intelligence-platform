# authz_roles

Role assignment rules used wherever roles are granted (user administration, invitations).

- `rolesBeyondGrantor` (pure): a grantor may only grant roles whose permissions they hold.
- `RoleAssignmentGuard` (`ROLE_ASSIGNMENT_GUARD`): resolves role codes visible to the
  organization (system roles + its own) and applies the rule.

Invariants: no self-escalation through invitations or role edits; unknown codes are rejected;
the last organization administrator cannot be removed (enforced by identity).
