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

## Milestone 5 — inventory and purchasing

- **Ledger + projection.** `stock_movements` is the append-only ledger (immutability trigger); `inventory_balances` holds the current quantities per SKU and storage location and is updated in the same transaction as each movement. `GET /inventory/reconciliation` proves `on_hand = Σ movements` and that the latest running balance matches.
- **One port for stock changes.** Every module changes stock through `INVENTORY_LEDGER` (`InventoryLedger.post(manager, posting)`), always inside the caller's transaction, so a goods receipt, its order-line updates, the movements, the balances and the audit record commit or roll back together.
- **Pure engine.** Stock rules (no negative stock, never below reserved + blocked, adjustment direction and reason) and purchase-order rules (receipt planning, over-receipt, status derivation, transitions, exact totals) live in `src/engine`, free of NestJS/TypeORM; an ESLint rule enforces this boundary. Engine `RuleViolation`s map to HTTP 422.
- **Concurrency.** Balance rows are locked `FOR UPDATE` in sorted key order (no deadlocks); receipts lock the purchase-order row first, so concurrent receipts serialise and cannot over-receive. Postings take `FOR SHARE` on the location and warehouse, which archival locks `FOR UPDATE` before checking for stock — archive and receive cannot interleave.
- **Idempotency.** Stock-changing requests carry a client-generated `operationId` (unique per organization) plus a SHA-256 of the canonical payload. A retry with the same payload returns the original result (HTTP 200, `replayed: true`); the same id with a different payload is a 409. Concurrent duplicates are resolved through the unique constraint. The UI generates one id per dialog opening, so double submits and retries are safe.
- **Defence in depth in the schema.** CHECK constraints for non-negative and available stock, movement direction per type, `received ≤ ordered`, and `line_total = round(unit_price × quantity, 4)`; composite foreign keys keep every reference inside one organization and every location inside its warehouse.
- **Money.** Line and order totals are computed with Decimal.js in the engine and stored as NUMERIC(18,4) strings; the PO currency is the supplier's currency. Catalog prices are used as defaults only when the offer is in the same currency.
- **Gap-free document numbers** (`PO-000001`, `GR-000001`) from a per-organization `document_sequences` row locked inside the creating transaction.
- **DATE columns are read as text** so no time-zone conversion can shift a calendar day.
- **Explicit SQL in repositories** for the ledger and purchasing: row locks, `ON CONFLICT` and recursive location paths are clearer and more predictable than ORM abstractions here.

## Milestone 6 — customers, draft sales orders, dashboard

- **Draft sales orders never touch inventory.** The sales module has no dependency on the inventory ledger; it only reads current stock on hand to show availability per line, for information. Reservation and fulfilment are future engine work (see `future-engine-boundaries.md`). An e2e test asserts stock is unchanged after a draft is created.
- **Sales order statuses in V0.1 are `draft` and `cancelled` only.** The engine (`engine/sales/sales-order-rules.ts`) refuses edits outside draft and new orders for customers that are on hold or archived.
- **Unit price is required on sales lines.** There is no price list yet, so guessing a price would be wrong. Totals use the same Decimal.js helpers as purchasing (`engine/shared/money.ts`).
- **Order currency is the customer's currency**; the shipping address defaults to the customer's default shipping address and must belong to that customer and be of type shipping.
- **One default address per customer and type**, enforced by a partial unique index; the first address of a type becomes the default.
- **Dashboard from real queries, sectioned by permission.** `GET /dashboard` returns `catalog`, `inventory`, `purchasing` and `sales` sections; a section is `null` when the user lacks that module's read permission, so one endpoint serves every role without leaking data.
- **Stock value is labelled with its method** (`last_purchase_price`): the most recent received unit price per SKU, per currency, with units that have no purchase price reported separately instead of being valued at zero. It is an indicator, not accounting valuation.
- **Charts follow the data-viz rules:** one axis per chart, a legend only for the two-series chart, colours from validated `--viz-series-*` tokens (light and dark chosen separately), and a data table under every chart because the orange series has low contrast on white. ECharts is tree-shaken (`shared/echarts-setup.ts`: bar chart, grid, legend, tooltip, canvas) and lazy loaded: ~153 kB gzipped instead of ~311 kB.
- **Theme switching sets `data-theme` before updating the signal**, so charts that read CSS variables in a computed re-render with the new palette.

## Milestone 7 — acceptance, documentation, cleanup

- **Acceptance runs on a fresh, isolated database** (`scip_e2e`, recreated by `scripts/db.sh reset-db`, which refuses the development database) against the **production Angular build**, served by a dependency-free Node static server with an `/api` proxy so the browser sees one origin as in development. This removes the dev-server reload flakiness seen in earlier milestones.
- **Backend restart is real**: the runner stops the API process and starts a new one between two Playwright phases; state passes through a temporary file that is deleted afterwards.
- **Secrets in acceptance**: the administrator password is generated per run and passed only through process environments; it is never printed or written to disk. The runner raises `LOGIN_RATE_LIMIT_PER_MINUTE` for its own API process because the regression suite signs in more often than the production default allows.
- **The runner spawns Playwright asynchronously**: a synchronous spawn blocked the in-process static server (found on the first run, where every page load timed out).
- **Bug found by the scenario**: the product-category dialog used `(ngSubmit)` on a form without a form directive, so the browser performed a native submit and reloaded the page. Fixed with an explicit `(submit)` handler.
- **ECharts is tree-shaken** to the bar chart, grid, legend, tooltip and canvas renderer.
- **No demo-data seeder in V0.1**: the referenced `seed:demo` script was removed rather than shipped broken; synthetic data comes from the UI, the API or the acceptance run.
