# Architecture

V0.1 is a **modular monolith**: one NestJS process, one PostgreSQL database and one Angular single-page application. Modules are separated by folders and dependency rules, not by network boundaries, so they can be split later without rewriting business rules.

```mermaid
flowchart LR
  subgraph Browser
    UI[Angular 20 SPA<br/>standalone components, signals,<br/>reactive forms, ECharts]
  end
  subgraph Node["Node 22 process (NestJS 11)"]
    API[API layer<br/>controllers, DTO validation,<br/>guards, exception filter]
    APP[Application layer<br/>services: transactions,<br/>authorization context, audit]
    ENG[Engine<br/>pure business rules<br/>no framework imports]
    INF[Infrastructure<br/>SQL repositories, migrations,<br/>inventory ledger, Argon2id]
  end
  DB[(PostgreSQL 16+<br/>project-local cluster)]
  UI -- "HTTPS/HTTP same origin /api/v1<br/>session cookie + XSRF header" --> API
  API --> APP
  APP --> ENG
  APP --> INF
  INF --> DB
```

## Layers

| Layer | Where | Responsibility | May depend on |
|---|---|---|---|
| Presentation | `frontend/src/app` | Screens, forms, client-side validation, accessibility | REST API only |
| API | `backend/src/modules/*/api` | Routes, DTO validation (class-validator), permission decorators, Swagger | application |
| Application | `backend/src/modules/*/application` | Use cases, transactions, tenant context, audit records | engine, infrastructure ports |
| Domain / engine | `backend/src/engine` | Pure rules: stock, purchasing, sales, money | nothing but Decimal.js |
| Infrastructure | `backend/src/modules/*/persistence`, `backend/src/infrastructure` | SQL, migrations, ledger implementation, hashing | database driver |

Controllers are thin: they read the tenant context (`@Tenant()`), pass the validated DTO to a service and return its result.

**The engine boundary is enforced by ESLint** (`backend/eslint.config.mjs`): files under `src/engine/**` cannot import `@nestjs/*`, `typeorm`, `pg`, `express`, `@angular/*` or anything from `modules`, `infrastructure` or `common`. Engine functions throw `RuleViolation`, which the HTTP exception filter maps to `422 Unprocessable Entity` with a `details.rule` code.

## Backend modules

| Module | Purpose |
|---|---|
| `authentication` | Login, logout, session cookies, CSRF, global guards |
| `identity` | Users, roles, permissions, profile, password hashing |
| `organizations` | Organization settings and membership |
| `audit` | Append-only audit trail (`audit_events`) |
| `products` | Categories, units of measure, products, SKUs (variants) |
| `suppliers` | Suppliers, contacts, supplier catalog (price, lead time per SKU) |
| `warehouses` | Warehouses and hierarchical storage locations |
| `inventory` | Ledger port, balances, movements, adjustments, reconciliation |
| `purchasing` | Purchase orders and goods receipts |
| `customers` | Customers and addresses |
| `sales` | Draft sales orders |
| `dashboard` | Read-only aggregate queries |
| `health` | Liveness and database check |

Modules talk to each other through exported providers only (for example `INVENTORY_LEDGER`, used by purchasing to post receipts).

## Request pipeline

```mermaid
sequenceDiagram
  participant B as Browser
  participant G1 as SessionAuthGuard
  participant G2 as CsrfGuard
  participant G3 as PermissionsGuard
  participant C as Controller
  participant S as Service
  participant DB as PostgreSQL
  B->>G1: request + scip_session cookie
  G1->>DB: look up SHA-256(token), check expiry/status
  G1->>G2: req.auth = tenant context
  G2->>G2: unsafe method? header X-XSRF-TOKEN == session CSRF token
  G2->>G3: ok
  G3->>G3: @RequirePermissions ⊆ context.permissions
  G3->>C: ok
  C->>S: validated DTO + TenantContext
  S->>DB: BEGIN … row locks … writes … audit … COMMIT
  S-->>B: JSON (errors: {statusCode, error, message, details})
```

## Frontend structure

- `core/` – API client (`ApiService`, `ApiError`), auth service and guards, theme, toasts, confirm dialog, breadcrumbs.
- `layouts/shell.component.*` – sidebar navigation filtered by permission, top bar, user menu.
- `features/<area>/` – lazy-loaded pages per route.
- `shared/` – data table, pagination, modal, form helpers, SKU picker, pipes, ECharts setup.
- `styles/` – design tokens (`tokens.css`, light and dark) and component CSS. Native CSS only.

All routes are lazy and protected by `authGuard` plus `permissionGuard` (route `data.permission`). The UI hides actions the user may not perform, but **the API is the authority**.

## Key cross-cutting decisions

See [decisions.md](decisions.md) for the full log. In short:

- Organization ownership on every business row, composite foreign keys `(organization_id, id)`.
- Explicit SQL in repositories for locking and reporting queries; TypeORM is used for migrations, connection management and transactions (`synchronize` is off).
- Money is `NUMERIC(18,4)` with a currency code, calculated with Decimal.js; quantities are integers.
- Timestamps are `timestamptz` in UTC; calendar dates are `DATE`, read as text.
- No Redis, no external services; works offline after `npm install`.
