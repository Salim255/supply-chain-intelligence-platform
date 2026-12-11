# Testing

Five layers of automated tests. All run offline against real PostgreSQL databases; nothing mocks authentication or the database in integration and browser tests.

| Layer | Tool | Location | What it proves |
|---|---|---|---|
| Engine and domain unit tests | Jest | `backend/src/**/*.spec.ts` | Pure rules: stock, purchasing, sales, money, codes, password policy, location hierarchy |
| API integration tests | Jest + Supertest | `backend/test/*.e2e-spec.ts` | Real NestJS app + real PostgreSQL (`scip_test`): auth, RBAC, tenancy, business flows, constraints, concurrency |
| Frontend unit tests | Karma + Jasmine (headless Chrome) | `frontend/src/**/*.spec.ts` | Guards, login form, PO receipt dialog, sales order form, warehouse tree, pipes |
| Browser regression tests | Playwright (local Chrome) | `tests/e2e/*.spec.ts` | UI flows against a running stack |
| Acceptance scenario (§21) | Playwright + `scripts/acceptance.mjs` | `tests/acceptance/scenario.spec.ts` | The full specified workflow on a fresh database, including a backend restart |

## Commands

```sh
npm run db:start                              # PostgreSQL must be running for integration tests

npm --prefix backend test                     # backend unit tests
npm --prefix backend run test:e2e             # API integration tests (isolated scip_test database)
npm run test:frontend                         # Karma, headless Chrome
npm run test                                  # all of the above

npm run test:acceptance                       # builds, fresh scip_e2e, §21 scenario + Playwright suite
npm run test:acceptance -- --skip-build       # reuse existing builds
npm run test:acceptance -- --scenario-only    # only the §21 scenario
npm run lint
```

`npm run test:e2e` (Playwright alone) expects a running stack plus `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` (and `E2E_BASE_URL`, default `http://127.0.0.1:4202`). `test:acceptance` provides all of that itself.

### Isolation

- The Jest global setup drops the `public` schema of `scip_test` and applies all migrations once per run; each suite creates its own organizations, so suites do not depend on each other's data.
- `scip_e2e` is dropped and recreated at the start of each acceptance run (`scripts/db.sh reset-db`, which refuses to touch the development database).
- The acceptance administrator gets a random password that exists only in memory of the runner and the test processes; it is never printed or written to disk.
- Playwright uses the installed Google Chrome (`channel: 'chrome'`); no browser binaries are downloaded.

## What the acceptance run does

```mermaid
flowchart LR
  A[db.sh start] --> B[reset-db scip_e2e] --> C[migration:run] --> D[build API + Angular]
  D --> E[bootstrap admin<br/>random password] --> F[start API :8102<br/>static server + /api proxy :4302]
  F --> G[Playwright phase 1<br/>steps 5–20] --> H[stop + start API<br/>step 21] --> I[Playwright phase 2<br/>steps 22–23] --> J[Playwright regression suite] --> K[stop processes, summary]
```

Phase 1 (through the browser): log in; create a category, a product with SKU, a supplier with a EUR 50.00 catalog price, a warehouse with a storage location; create a purchase order for 100 units at EUR 50, confirm it, receive 60 → stock 60 and remaining 40, receive 40 → stock 100, status *Received*, total EUR 5,000.00 (UI and API: `"5000.0000"`); check the movement history (+60, +40 with balances 60 and 100) and the dashboard (100 units, stock value EUR 5,000.00, 0 open orders); create a read-only analyst account.

Phase 2, after the API process has been replaced: all records are still there (product + category, supplier, warehouse, PO with two receipts and total, stock 100, three-row ledger view, reconciliation passes). Then the analyst signs in: no *Adjust stock* or *Receive goods* buttons, a direct `POST /inventory/adjustments` with the analyst's valid session and CSRF token returns **403**, and stock is still 100.

## Coverage of the required test cases (§20)

| Requirement | Where |
|---|---|
| Valid login / invalid login / logout | `authentication.e2e-spec.ts`; `tests/e2e/auth.spec.ts` |
| Session expiration | `authentication.e2e-spec.ts` › rejects an expired session |
| Disabled account | › disabling an account revokes its sessions and blocks login |
| Unauthorized resource access | › rejects unauthenticated access…, › rejects users that lack the required permission; analyst tests in every business suite; acceptance step 23 |
| Cross-organization access rejection | › prevents cross-organization access…; tenant tests in catalog and sales suites |
| Duplicate SKU rejection | `catalog.e2e-spec.ts` (API and database level); `tests/e2e/catalog.spec.ts` |
| Warehouse location validation | `catalog.e2e-spec.ts` (cycles, foreign parents, archived children); `location-hierarchy.spec.ts`; `warehouse-detail.component.spec.ts` |
| Opening inventory | `inventory-purchasing.e2e-spec.ts` › records opening stock… |
| Positive and negative adjustments | › requires a reason for corrections and validates direction per kind; `stock-rules.spec.ts` |
| Negative inventory prevention | › rejects changes that would make stock negative…; `stock-rules.spec.ts` |
| Duplicate stock movement prevention | › is idempotent…, › handles concurrent duplicates…, › replays a retried receipt… |
| Purchase order creation | › creates a draft order priced from the supplier catalog… |
| Partial and complete goods receipt | › receives 60 then 40…; `tests/e2e/purchasing.spec.ts`; acceptance |
| Excess receipt rejection | › serialises concurrent receipts…; `purchase-order-rules.spec.ts` (over_receipt); `purchase-order-detail.component.spec.ts` |
| Exact purchase totals | › uses exact decimal arithmetic…; acceptance (EUR 5,000.00) |
| Inventory reconciliation | › reconciliation confirms every balance equals its movement history; acceptance phase 2 |
| Frontend: login, protected navigation, business forms | `login.component.spec.ts`, `auth.guards.spec.ts`, PO and SO detail specs, Playwright suites |

## Latest results

Recorded on 2026-12-11 on macOS (arm64), Node 22, PostgreSQL 14, Chrome 158. See the final section of the README for the same numbers.

| Suite | Result |
|---|---|
| Backend unit (`npm --prefix backend test`) | 7 suites, 37 tests passed |
| Backend integration (`npm --prefix backend run test:e2e`) | 4 suites, 70 tests passed |
| Frontend unit (`npm run test:frontend`) | 24 tests passed |
| Acceptance §21 (`npm run test:acceptance`) | steps 5–20 passed; backend restarted; steps 22–23 passed |
| Playwright regression suite (inside the acceptance run) | 9 tests passed |
| Lint (`npm run lint`) | no errors or warnings |

Known flakiness: when Playwright runs against `ng serve` (development server) right after source changes, the dev server can reload while it optimises new lazy chunks and a test may fail once. The acceptance run serves the production build and is not affected.
