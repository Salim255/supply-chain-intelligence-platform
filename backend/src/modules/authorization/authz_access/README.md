# authz_access

- Decorators: `@Public()`, `@Authenticated()`, `@RequirePermissions(...)`, `@CurrentAuth()`, `@Tenant()`.
- `AccessGuard` (global, last in the chain): deny-by-default. A route without an access
  declaration is refused. Business routes additionally require an active organization, no
  pending password change and no pending MFA enrollment. Denials are recorded as
  `auth.authorization_denied`.
- `PermissionResolver` (`PERMISSION_RESOLVER`): effective permissions of an active member
  of an active organization, plus whether the organization's policy requires MFA.

Invariant: the backend checks every protected operation; Angular guards are convenience only.
