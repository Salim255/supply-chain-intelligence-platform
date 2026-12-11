# Decision log

Decisions taken while implementing V0.1, in milestone order. Each entry states the decision and the reason.

## Milestone 1 — environment and repository

- **Node 22 via nvm (`.nvmrc`).** The machine's default Node was not 22; nvm keeps the project version explicit without touching system Node.
- **Project-local PostgreSQL cluster** in `.local/postgres` on `127.0.0.1:5433` (`scripts/db.sh`). The existing cluster on `:5432` is never touched; `init` refuses to run if the data directory already exists. No root, no systemd.
- **Pinned framework majors** (NestJS 11, TypeORM 0.3, Angular 20, TypeScript 5.9): newest versions whose behaviour is well understood; newer majors were not adopted without verification.
- **Credentials generated locally** into git-ignored files (`.local/*.pw`, `backend/.env`); only `.env.example` with placeholder values is committed.

## Milestone 2 — database, authentication, authorization

- **Migrations only, `synchronize` disabled.** Migrations are listed explicitly (`migrations/index.ts`) so build output and CLI use the same set.
- **Opaque session tokens** (32 random bytes) in an HttpOnly, SameSite=Lax cookie; only the SHA-256 hash is stored. Chosen over JWT because sessions must be revocable (logout, deactivation, password change) and nothing is kept in `localStorage`.
- **CSRF: double-submit cookie bound to the session.** `XSRF-TOKEN` cookie + `X-XSRF-TOKEN` header; for authenticated requests the header must equal the session's stored token, which is rotated at login. Angular's built-in XSRF support sends the header.
- **Argon2id** (m=19 MiB, t=2, p=1 — OWASP baseline). Unknown users still run a dummy verification so response timing does not reveal which emails exist.
- **Lockout + rate limit**: 5 failed attempts lock the account for 15 minutes; the login route is additionally rate limited per IP. Errors are generic.
- **Audit events are append-only**, enforced by a database trigger, and are written inside the same transaction as the change they describe.
- **Tenant isolation** in every query (`organization_id` filter) and composite foreign keys `(organization_id, id)` so a row can never reference another organization's row. Cross-tenant access returns 404, not 403.

## Milestone 3 — Angular shell

- **Standalone components, signals for state, Reactive Forms**, lazy routes per feature, native CSS with design tokens (light/dark via `data-theme`).
- **Route permission data mirrors API permissions**; the UI hides what the user cannot do, but the API is the authority.

## Milestone 4 — products, suppliers, warehouses

- **SKU codes are normalised to upper case** and unique per organization (database check + unique index); SKU codes are immutable after creation because stock and purchasing history refer to them.
- **Archive instead of delete** once referenced: deleting a product that is referenced fails with 409 and a hint to archive it.
- **One preferred supplier per SKU**, enforced in the application service inside a transaction.
- **Storage-location hierarchy** is validated twice: a pure domain function (`location-hierarchy.ts`, no framework imports) rejects self-parenting, cycles and depth > 8, and a database trigger rejects cycles as a last line of defence. The UI only offers valid parents.
- **Warehouse/location archival is blocked while stock is held** — the check is wired in now and implemented against the inventory ledger in Milestone 5.
- **Production build is non-incremental** (`tsconfig.build.json`): Nest's `deleteOutDir` combined with a stale `.tsbuildinfo` silently omitted unchanged files from `dist/`.
