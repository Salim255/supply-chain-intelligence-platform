# auth_audit

Implements `SecurityEventRecorder` on top of the append-only `audit_events` table
(action `auth.<type>`, see `auth_shared/constants/security-events.ts`).

Invariants:
- Events are written in the same transaction as the change when a manager is passed.
- Metadata keys resembling secrets (password, token, code, secret, hash, cookie, csrf) are
  rejected; actors only record identifiers, counts and reasons.
- Access: `GET /api/v1/audit-events` requires `audit.read` and is scoped to the organization.
  Retention: no automatic deletion in V0.1 (the trigger forbids it); see the threat model.
