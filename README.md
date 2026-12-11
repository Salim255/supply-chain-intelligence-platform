# Supply Chain & Inventory Intelligence Platform — V0.1

A web application for wholesalers, retailers, distributors and manufacturers to manage products, suppliers, warehouses, stock, purchasing and customer orders. V0.1 is the operational foundation: real authentication, a real PostgreSQL schema with migrations, an append-only inventory ledger, purchasing with partial receipts, customers with draft sales orders, and a dashboard built from live queries. Advanced planning and optimization engines are designed for but not yet built (see [docs/future-engine-boundaries.md](docs/future-engine-boundaries.md)).

**Stack**: Angular 20 (standalone, strict TypeScript, signals, reactive forms, native CSS, ECharts, Lucide) · Node 22 · NestJS 11 · TypeORM 0.3 (migrations only, `synchronize` off) · PostgreSQL · class-validator · Argon2id · Swagger · Decimal.js · Jest/Supertest · Karma · Playwright (local Chrome). No Docker, no Redis, no cloud services; runs fully offline after installing dependencies.

## Features

| Area | What works |
|---|---|
| Authentication | Email + password login, server-side sessions in HttpOnly cookies, CSRF protection, "remember this device", logout, password change, account lock after failed attempts, login rate limit |
| Authorization | Six roles, 20 permissions, per-organization membership; UI hides what you cannot do, API enforces it; tenant isolation everywhere |
| Administration | Users (create, roles, disable, reset password), roles overview, organization settings, audit log |
| Products | Categories, units of measure, products with several SKUs, archive/activate, duplicate-SKU protection |
| Suppliers | Suppliers, contacts, supplier catalog with price, currency, lead time, minimum order quantity, preferred supplier |
| Warehouses | Warehouses and nested storage locations (zones, aisles, racks, bins) with cycle protection |
| Inventory | Stock on hand per SKU and location, ledger of immutable movements, opening stock, adjustments with reasons, issues, no negative stock, idempotent operations, reconciliation |
| Purchasing | Draft → confirmed → partially received → received; cancel; exact Decimal totals; goods receipts into storage locations with over-receipt protection |
| Customers & sales | Customers with billing/shipping addresses; draft sales orders with lines, totals and informational availability (drafts never reserve or change stock) |
| Dashboard | KPIs, stock movements per day (30 days), units per warehouse, purchase orders per status, recent movements; every chart has a data table; light and dark theme |

## Quick start

Prerequisites: Node 22 (≥ 22.12), PostgreSQL 14+ server binaries (`initdb`, `pg_ctl`, `psql`), Google Chrome. Details and troubleshooting: [docs/development-setup.md](docs/development-setup.md).

```sh
npm run install:all                 # root, backend, frontend dependencies

npm run db:init                     # project-local cluster in .local/postgres, port 5433
npm run db:start
npm run db:create                   # role, databases scip + scip_test, backend/.env with generated credentials
npm run db:migrate

BOOTSTRAP_ADMIN_EMAIL=admin@example.test BOOTSTRAP_ADMIN_NAME="Dev Admin" \
BOOTSTRAP_ORG_CODE=DEMO BOOTSTRAP_ORG_NAME="Demo Distribution (synthetic)" \
npm --prefix backend run bootstrap:admin        # prompts for the password (12+ chars, letters and digits)

npm run backend:dev                 # terminal 1: API on http://127.0.0.1:8002/api/v1 (Swagger at /api/docs)
npm run frontend:dev                # terminal 2: app on http://127.0.0.1:4202
```

The scripts never touch an existing PostgreSQL cluster: the project runs its own cluster on its own port, and `db:init` refuses to overwrite a data directory.

## Tests

```sh
npm run db:start
npm run test                        # backend unit + API integration (isolated scip_test) + frontend unit
npm run test:acceptance             # fresh scip_e2e database, production build, §21 scenario incl. backend restart, Playwright suite
npm run lint
```

Latest results (2026-12-11, macOS arm64, Node 22, PostgreSQL 14, Chrome 158):

| Suite | Result |
|---|---|
| Backend unit | 7 suites, 37 tests passed |
| Backend API integration | 4 suites, 70 tests passed |
| Frontend unit (Karma) | 24 tests passed |
| Acceptance scenario §21 | steps 5–20 passed · backend restarted · steps 22–23 passed |
| Playwright regression suite | 9 tests passed |
| ESLint (backend + frontend) | clean |

More in [docs/testing.md](docs/testing.md).

## Repository structure

```
.
├── backend/                     NestJS API
│   ├── src/
│   │   ├── engine/              pure business rules (stock, purchasing, sales, money) – no framework imports
│   │   ├── modules/             feature modules: api/ (controllers, DTOs), application/ (services), persistence/ (SQL)
│   │   ├── common/              auth decorators, errors, pagination, persistence helpers
│   │   ├── config/              typed, validated configuration
│   │   └── infrastructure/      data source, migrations, bootstrap command
│   └── test/                    API integration tests (Supertest, real PostgreSQL)
├── frontend/                    Angular app
│   └── src/app/{core,layouts,features,shared}, src/styles (tokens + components CSS)
├── tests/
│   ├── e2e/                     Playwright regression tests
│   └── acceptance/              §21 acceptance scenario
├── scripts/
│   ├── db.sh                    project-local PostgreSQL management
│   └── acceptance.mjs           end-to-end acceptance runner
├── docs/                        architecture, domain, database, API, auth, setup, testing, engines, decisions
└── .env.example                 documented configuration keys (no secrets)
```

## Documentation

- [Architecture](docs/architecture.md) – layers, modules, request pipeline
- [Business domain](docs/business-domain.md) – glossary, purchasing, goods receipt and inventory flows
- [Entity relationships](docs/entity-relationships.md) – ER diagrams, cardinalities, ownership
- [Database](docs/database.md) – cluster, migrations, conventions, integrity rules
- [Authentication](docs/authentication.md) – sessions, CSRF, passwords, roles and permissions
- [API](docs/api.md) – conventions, errors, endpoints
- [Development setup](docs/development-setup.md) · [Testing](docs/testing.md)
- [Future engine boundaries](docs/future-engine-boundaries.md) · [Decision log](docs/decisions.md)

## Known limitations of V0.1

- Sales orders are drafts only: no confirmation, reservation, picking, shipping or invoicing; nothing reserves stock (`reserved` stays 0).
- No stock transfers between warehouses; no returns.
- Whole units only; no unit conversions.
- Stock value on the dashboard uses the last purchase price per SKU (an indicator, labelled as such), not FIFO or weighted average.
- Multi-currency amounts are shown per currency; there are no exchange rates.
- No demo data seeder: data is entered through the UI or the API (the acceptance run creates its own synthetic data).
- No email delivery (password resets are done by an administrator), no file import/export, no backups tooling.
- English UI only; dates and numbers are formatted with Angular's default en-US locale (times in the browser's time zone).
- Development setup only: TLS termination, process supervision and production hardening are out of scope (set `COOKIE_SECURE=true` behind HTTPS).
- The planning and optimization engines (reservation, allocation, valuation, forecasting, replenishment, procurement and distribution optimization, simulation) are documented but not implemented.
