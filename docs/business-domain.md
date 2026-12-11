# Business domain

This page explains the business words used in the application in plain English, and the rules the system enforces.

## Glossary

| Term | Meaning |
|---|---|
| **Organization** | A company using the platform. All data belongs to exactly one organization; users of one organization never see another's data. |
| **Product** | Something the company buys, stores or sells, such as "Hex bolt M8". |
| **SKU** (stock keeping unit, also *variant*) | One specific, countable version of a product, such as "Hex bolt M8, zinc plated, box of 100". Stock is always counted per SKU. A SKU code is unique within an organization and cannot be changed after creation. |
| **Category** | A group of products, used for filtering. |
| **Unit of measure** | How a SKU is counted (EA = each, BOX, …). V0.1 counts whole units only. |
| **Supplier** | A company the organization buys from. |
| **Supplier catalog** | Which SKUs a supplier offers, at what purchase price, lead time and minimum order quantity. One supplier per SKU can be marked *preferred*. |
| **Warehouse** | A physical site that holds stock. |
| **Storage location** | A place inside a warehouse (zone → aisle → rack → bin), organised as a tree up to 8 levels deep. |
| **Stock on hand** | Units physically present at a location. |
| **Reserved / blocked** | Units on hand that may not be used (reserved for an order, blocked for quality). In V0.1 nothing reserves stock yet; the columns exist for later. |
| **Available** | On hand − reserved − blocked. |
| **Stock movement** | One line in the inventory ledger: a dated, signed change of stock at one location (+60 received, −3 issued). Movements are never edited or deleted. |
| **Opening stock** | The first quantity recorded for a SKU at a location when the system is introduced. |
| **Adjustment** | A correction after a count (for example −2 damaged), always with a reason. |
| **Issue** | Stock taken out for use outside sales (samples, scrap). |
| **Purchase order (PO)** | A request to a supplier to deliver SKUs at agreed prices. |
| **Goods receipt (GR)** | The record that ordered goods arrived. Posting a receipt increases stock. |
| **Customer** | A company the organization sells to. |
| **Sales order (SO)** | A customer's order. In V0.1 only *drafts* exist: they record what the customer wants and never change stock. |
| **Reconciliation** | A check that the current balances equal the sum of all movements. |

## Purchasing lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft: create
  draft --> draft: add / edit / remove lines
  draft --> confirmed: confirm (needs ≥ 1 line)
  draft --> cancelled: cancel
  confirmed --> partially_received: receipt for part of the quantity
  confirmed --> received: receipt for everything
  partially_received --> partially_received: further partial receipt
  partially_received --> received: last receipt
  confirmed --> cancelled: cancel (nothing received yet)
  received --> [*]
  cancelled --> [*]
```

Rules:

- Lines can only change while the order is a draft. Quantities are whole numbers ≥ 1; prices are ≥ 0 with up to 4 decimals.
- The order currency is the supplier's currency. A line without a price uses the supplier catalog price when it is in the same currency.
- Line total = quantity × unit price, rounded to 4 decimals; order total = sum of line totals (Decimal.js, never floating point).
- A receipt may not exceed the remaining quantity of any line (*excess receipt rejection*).
- The status is derived from the received quantities: some received → *partially received*, all received → *received*.

## Goods receipt

```mermaid
sequenceDiagram
  actor U as Warehouse operator
  participant UI as Angular
  participant P as PurchasingService
  participant E as Engine (planReceipt)
  participant L as InventoryLedger
  participant DB as PostgreSQL
  U->>UI: Receive goods: 60 units → RCV-01
  UI->>P: POST /purchase-orders/:id/receipts {operationId, lines}
  P->>DB: BEGIN; idempotency check on operationId
  P->>DB: SELECT purchase order FOR UPDATE
  P->>E: plan receipt (remaining, over-receipt, new status)
  E-->>P: plan or RuleViolation (422)
  P->>DB: INSERT goods_receipt GR-000001 + lines
  P->>L: post movements (+60 receipt)
  L->>DB: lock balances FOR UPDATE (sorted), INSERT stock_movements, UPSERT balances
  P->>DB: UPDATE line quantity_received, order status, audit event
  P->>DB: COMMIT
  P-->>UI: receipt + updated order
```

## Inventory movements

```mermaid
flowchart TD
  A[Opening stock +] --> L[(stock_movements<br/>append-only ledger)]
  B[Goods receipt +] --> L
  C[Adjustment ±<br/>reason required] --> L
  D[Issue −] --> L
  L -->|same transaction| BAL[(inventory_balances<br/>on hand / reserved / blocked)]
  BAL --> R{Reconciliation:<br/>on hand = Σ movements?}
```

Rules:

- **No negative stock**: a movement that would take on hand below zero, or below reserved + blocked, is rejected (422) and nothing is written.
- **No duplicates**: every stock-changing request carries an `operationId`. Sending the same request again returns the first result (`replayed: true`) instead of moving stock twice; reusing the id for a different request is a conflict (409).
- Each movement stores the balance after it, so the ledger reads like a bank statement.
- Stock cannot be held in archived warehouses or locations, and a warehouse or location that still holds stock cannot be archived.

## Customers and draft sales orders

- Customers have a status: *active*, *on hold* (no new orders) or *archived*.
- Customers have billing and shipping addresses; one default per type.
- A draft sales order uses the customer's currency and default shipping address. Lines need an explicit unit price.
- Each line shows **availability now** (in stock / partly / out of stock across all warehouses) for information only. **Drafts never reserve or reduce stock.** Confirming, reserving, picking and shipping are future work.

## Dashboard

The dashboard shows real figures from the database: units on hand and available, SKUs in or out of stock, stock value at the last purchase price (per currency, labelled as such), open and overdue purchase orders, draft sales orders, movements per day for the last 30 days (UTC), units per warehouse and purchase orders per status. Each section appears only for users who may read that area.
