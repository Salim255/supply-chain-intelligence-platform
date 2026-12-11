# authz_tenant

The tenant context: every authenticated request carries the session's active organization.
Services receive `TenantContext` explicitly and filter every query by `organization_id`;
composite foreign keys `(organization_id, id)` make cross-tenant references impossible in
the database. A record of another organization answers 404, never 403, so its existence
is not revealed.

Invariant: the organization never comes from the request body or URL, only from the session.
