# Database

PostgreSQL (developed and tested with the locally installed PostgreSQL 14 server; any version ≥ 13 provides the built-in `gen_random_uuid()`) in a **project-local cluster** under `.local/postgres`, listening on `127.0.0.1:5433`. No Docker, no root, no systemd. The script never touches another cluster: `init` refuses to run if the data directory exists, and the cluster uses its own port.

## Databases and roles

| Name | Purpose |
|---|---|
| `scip_superuser` | Cluster superuser created by `initdb`; password generated into `.local/postgres-superuser.pw` (mode 600). Used only by `scripts/db.sh`. |
| `scip_app` | Application role, no superuser/createdb/createrole rights; owns the databases. Password generated into `.local/postgres-app.pw`. |
| `scip` | Development database. |
| `scip_test` | Backend integration tests (`npm --prefix backend run test:e2e`); migrated and cleaned by the test setup. |
| `scip_e2e` | Browser acceptance run; dropped and recreated by `scripts/acceptance.mjs` each time. |

`scripts/db.sh create` writes `backend/.env` (mode 600, gitignored) with the generated connection strings. Nothing secret is committed; `.env.example` documents every key.

## Commands

```sh
sh scripts/db.sh init            # once: create the cluster
sh scripts/db.sh start           # start (pg_ctl), log in .local/postgres.log
sh scripts/db.sh create          # once: role, databases, backend/.env
npm run db:migrate               # apply migrations to the dev database
npm --prefix backend run migration:show
npm --prefix backend run migration:revert   # revert the latest migration
sh scripts/db.sh reset-test      # recreate scip_test
sh scripts/db.sh reset-db scip_e2e   # recreate any non-dev database
sh scripts/db.sh stop
```

Use `PG_BIN=/path/to/postgresql/bin` if `initdb`/`pg_ctl` are not on `PATH`.

## Migrations

TypeORM migrations, `synchronize` disabled, run explicitly. Each migration has a working `down`.

| Migration | Contents |
|---|---|
| `1700000000001-IdentitySchema` | Organizations, users, profiles, preferences, memberships, roles, permissions (seeded catalogue and six system roles), sessions, audit events (append-only), the `scip_forbid_mutation` trigger function |
| `1700000000002-CatalogSuppliersWarehouses` | Units of measure, categories, products, variants (SKUs), suppliers, contacts, supplier catalog, warehouses, storage locations (`scip_storage_location_no_cycle` trigger) |
| `1700000000003-InventoryPurchasing` | Document sequences, inventory balances, stock movements (immutable), adjustments, purchase orders and lines, goods receipts and lines |
| `1700000000004-CustomersSales` | Customers, customer addresses, sales orders and lines |

Status at the end of V0.1: all four applied to the development database (`npm --prefix backend run migration:show` lists them with `[X]`). The integration test setup applies all migrations to `scip_test`, and the acceptance run applies them to a freshly created `scip_e2e`. Reverting and re-applying migrations 3 and 4 was checked manually on `scip_test` during development; it is not an automated test.

## Conventions

- **Keys**: UUID primary keys (`gen_random_uuid()`); composite unique `(organization_id, id)` on business tables so child tables can use composite foreign keys.
- **Ownership**: every business row has `organization_id NOT NULL`; every query filters by it.
- **Time**: `timestamptz` in UTC (the cluster's `timezone` is UTC); calendar dates (`order_date`, `expected_date`) are `DATE`.
- **Money**: `NUMERIC(18,4)` plus `currency CHAR(3)` (ISO 4217, upper-case check). Line totals are checked: `line_total = round(quantity × unit_price, 4)`.
- **Quantities**: `integer`, with checks (`> 0` for order lines, `>= 0` for balances).
- **Archival**: `status` columns (`active`/`archived`, …) instead of deletes for referenced master data.
- **Auditing**: `created_at`, `updated_at` (set by the services on every update), `created_by` where relevant, plus `audit_events` written in the same transaction.
- **Indexes**: on every foreign key used for lookups, on `(organization_id, status)`, on case-insensitive search columns, and partial unique indexes for "one default/preferred" rules.

## Integrity rules enforced in the database

| Rule | Mechanism |
|---|---|
| No negative stock; available ≥ 0 | `CHECK` on `inventory_balances` |
| Movement direction matches its type (receipt > 0, issue < 0, …) | `CHECK` on `stock_movements` |
| Ledger, adjustments, receipts and audit trail cannot be edited | `scip_forbid_mutation` triggers (UPDATE/DELETE raise) |
| Duplicate stock operation | unique `(organization_id, operation_id)` |
| Received ≤ ordered | `CHECK` on `purchase_order_lines` |
| Location tree has no cycles | trigger on `storage_locations` |
| Balance, movement and receipt locations belong to the stated warehouse | composite foreign keys `(warehouse_id, storage_location_id)` |
| One preferred supplier per SKU; one default address per customer and type | partial unique indexes |
| SKU code unique per organization, upper-case only | unique `(organization_id, sku)` + `CHECK` on the format; the API upper-cases input |

Constraint violations are translated into readable API errors (`409` for unique/foreign key, `422` for checks) by `common/errors/postgres-errors.ts`.

## Backups

Not part of V0.1. For local work, `pg_dump -h 127.0.0.1 -p 5433 -U scip_app scip > backup.sql` works with the app password; **never commit dumps**.
