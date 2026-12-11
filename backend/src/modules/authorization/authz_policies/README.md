# authz_policies

Organization security policy (`security_policies`): the roles whose members must use
two-step verification. Exposed at `GET/PUT /api/v1/security-policy` (organization.manage).

Enforcement happens per request: the permission resolver reports `mfaRequiredByPolicy`
and the access guard blocks business endpoints until the member enrolls. Account and
authentication endpoints stay reachable so the member can enroll.
