# Authorization

Separate from authentication: authentication establishes *who* is calling (session),
authorization decides *what* they may do.

| Child | Responsibility |
|---|---|
| `authz_permissions` | Permission catalogue and system role codes |
| `authz_access` | Access decorators, deny-by-default `AccessGuard`, permission resolver |
| `authz_tenant` | Tenant context types; organization isolation rules |
| `authz_roles` | Privilege-escalation rule for granting roles |
| `authz_policies` | Organization security policy (MFA-required roles) |
| `authz_shared` | Metadata keys and access-denial errors |

The only dependency on authentication is the `SecurityEventRecorder` contract (token),
used to log denials.
