# Future engine boundaries

V0.1 implements **operational** inventory, purchasing and draft sales. The advanced planning and optimization engines listed below are **not implemented**. This page records what each is responsible for, what it consumes and produces, and where it will plug in, so that it can replace or extend today's code without changing the Angular app or the REST API.

## Ground rules for every engine

- Lives under `backend/src/engine/<name>/` as plain TypeScript: no NestJS, TypeORM, `pg`, Express or Angular imports (enforced by ESLint today).
- Deterministic: the same inputs give the same outputs. Time, randomness (seeded) and data are passed in, never read globally.
- Exact arithmetic: integers for quantities, Decimal.js for money and rates.
- Inputs and outputs are plain data types; adapters in `modules/*` load data from PostgreSQL and persist results inside the caller's transaction.
- Original engineering work: no external optimization platforms or solver services substituted for the engines.

```mermaid
flowchart TB
  subgraph API["Stable REST API /api/v1 (unchanged for the UI)"]
  end
  subgraph Modules["NestJS application modules (adapters)"]
    INV[inventory]:::now
    PUR[purchasing]:::now
    SAL[sales]:::now
    PLAN[planning - future]:::future
  end
  subgraph Engine["src/engine (pure TypeScript)"]
    E1[1 ledger + reconciliation]:::partial
    E2[2 reservation]:::future
    E3[3 allocation]:::future
    E4[4 valuation]:::future
    E5[5 forecasting]:::future
    E6[6 replenishment]:::future
    E7[7 procurement optimization]:::future
    E8[8 distribution optimization]:::future
    E9[9 simulation]:::future
  end
  API --> Modules
  INV --> E1
  SAL -.-> E2 -.-> E3
  INV -.-> E4
  PLAN -.-> E5 -.-> E6 -.-> E7
  E6 -.-> E8
  E9 -.-> E1 & E2 & E3 & E5 & E6
  classDef now fill:#e6f0fb,stroke:#257de0
  classDef partial fill:#fff4e5,stroke:#f47230
  classDef future fill:#f4f4f5,stroke:#999,stroke-dasharray:4 3
```

## Where V0.1 already draws the line

| Seam | Today | Future engine plugs in by |
|---|---|---|
| `INVENTORY_LEDGER` port (`modules/inventory/application/inventory-ledger.ts`): `post(manager, LedgerPosting) → PostedMovement[]` | `PostgresInventoryLedger`: row locks, balance upsert, immutable movement rows | Providing another implementation of the same port; callers (adjustments, goods receipts) do not change |
| `engine/inventory/stock-rules.ts` | Non-negative stock, available ≥ reserved + blocked, adjustment direction, reconciliation comparison | Extending the pure rules; the ledger adapter keeps calling them |
| `inventory_balances.reserved` / `.blocked` | Columns exist, always 0 | Reservation engine writes them through the ledger port |
| `engine/purchasing/purchase-order-rules.ts` | Receipt planning, statuses, totals | Procurement optimization produces *proposed* orders; humans confirm them through the existing purchasing API |
| `engine/sales/sales-order-rules.ts` + informational availability | Drafts only, no stock effect | Reservation/allocation engines add confirm → reserve → allocate |
| `GET /dashboard` stock value (`last_purchase_price`, labelled) | Indicator, not accounting | Valuation engine supplies FIFO / weighted-average values under a new `method` |

## The engines

### 1. Deterministic inventory ledger and reconciliation engine (partially present)

- **Responsibility**: the single source of truth for stock: apply postings atomically, guarantee invariants (no negative stock, idempotent operations, ordered locking), rebuild balances from the ledger and explain any difference.
- **Inputs**: postings (operation id, movement type, lines of SKU × location × signed quantity, reference), current balances, movement history.
- **Outputs**: accepted movements with running balances, or a rule violation; reconciliation report (per SKU/location: expected, actual, difference, first divergent movement).
- **Boundary**: the `INVENTORY_LEDGER` port and `GET /inventory/reconciliation`. V0.1 already implements posting and a comparison; replay-based rebuild, snapshots and explanations are future work.

### 2. Concurrent stock reservation engine

- **Responsibility**: reserve available stock for confirmed demand (sales orders, transfers) without overselling under concurrency; release, expire and convert reservations.
- **Inputs**: reservation requests (demand line, SKU, quantity, priority, deadline), available stock per location, existing reservations.
- **Outputs**: reservations (full or partial), back-order quantities, reservation events posted to the ledger (reserved quantity changes).
- **Boundary**: a new `POST /sales-orders/:id/confirm` will call it; balances change only through the ledger port. Drafts stay unaffected.

### 3. Multi-warehouse allocation engine

- **Responsibility**: decide which warehouse(s) and locations fulfil each demand line.
- **Inputs**: demand with ship-to address and due date, stock and reservations per warehouse, lead times and cost parameters, rules (single-source, split limits).
- **Outputs**: allocation plan per line (warehouse, location, quantity, expected ship date) with an explanation of the choice.
- **Boundary**: called by the reservation engine; results are visible on the sales order API.

### 4. FIFO and weighted-average valuation engine

- **Responsibility**: value stock and cost of goods per SKU, currency and method.
- **Inputs**: receipt movements with unit cost and currency (goods receipt lines already store price), issue movements, adjustments, valuation method per organization.
- **Outputs**: cost layers (FIFO) or moving average per SKU, value of each outgoing movement, stock value at any date.
- **Boundary**: consumes the immutable ledger; exposes values through dashboard and future reporting endpoints. No change to how stock is posted.

### 5. Statistical demand forecasting engine

- **Responsibility**: forecast demand per SKU (and location) with uncertainty.
- **Inputs**: historical demand (shipments, later), calendar, promotions/events, seasonality settings.
- **Outputs**: forecast series per period with prediction intervals and accuracy metrics on back-tests.
- **Boundary**: a `planning` module schedules runs and stores results; read via new `/planning/forecasts` endpoints.

### 6. Replenishment planning engine

- **Responsibility**: decide when and how much to reorder per SKU and location.
- **Inputs**: forecasts, stock on hand and on order (open PO lines), reservations, lead times and MOQs from the supplier catalog, service-level targets, safety-stock policy.
- **Outputs**: reorder proposals (SKU, location, quantity, need-by date) with reasoning; safety stock and reorder points.
- **Boundary**: proposals are reviewed in the UI and turned into draft purchase orders through the existing `POST /purchase-orders` API.

### 7. Procurement optimization engine

- **Responsibility**: choose suppliers and order quantities for replenishment proposals at minimum total cost.
- **Inputs**: proposals, supplier catalog (price, currency, lead time, MOQ, preferred flag), budgets, constraints.
- **Outputs**: proposed purchase orders grouped per supplier, with cost and lead-time trade-offs explained.
- **Boundary**: produces drafts only; confirmation remains a human action through the purchasing API.

### 8. Distribution optimization engine

- **Responsibility**: plan stock transfers between warehouses and outbound distribution.
- **Inputs**: stock positions, forecasts per region, transport lanes, capacities and costs.
- **Outputs**: transfer proposals and distribution plans.
- **Boundary**: future transfer documents post movements through the ledger port (a transfer is a paired −/+ posting).

### 9. Deterministic supply chain simulation engine

- **Responsibility**: replay or simulate the supply chain over time to test policies ("what if lead times grow by 20 %?").
- **Inputs**: a snapshot of master data and stock, demand scenarios, policies, a random seed.
- **Outputs**: simulated event timeline, KPIs (service level, stock value, stock-outs), comparison between scenarios.
- **Boundary**: runs entirely in memory on the pure engines above (ledger rules, reservation, allocation, replenishment); never writes to operational tables.

## What will not change for the frontend

The Angular app talks only to `/api/v1`. Existing endpoints keep their request and response shapes; engines add fields (for example `reserved`, `valuationMethod`) and new endpoints rather than changing current ones.
