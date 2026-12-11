# Entity relationships

Every business table has an `organization_id`. References between business rows use **composite foreign keys `(organization_id, id)`**, so a row can only ever point to a row of the same organization. All ids are UUIDs.

Notation: `||--o{` = one to zero-or-many, `||--|{` = one to one-or-many, `|o--o{` = optional parent.

## Identity and access

```mermaid
erDiagram
  organizations ||--o{ organization_members : "has"
  users ||--o{ organization_members : "belongs via"
  organization_members ||--o{ member_roles : "is granted"
  roles ||--o{ member_roles : "assigned in"
  roles ||--o{ role_permissions : "includes"
  permissions ||--o{ role_permissions : "granted by"
  users ||--o{ sessions : "signs in with"
  users ||--|| user_profiles : "has"
  users ||--|| user_preferences : "has"
  organizations ||--o{ audit_events : "records"
```

| Relationship | Cardinality | Ownership / notes |
|---|---|---|
| organization → members | 1 : 0..n | A user can be a member of several organizations; a session acts in one organization at a time. |
| member → roles | n : m via `member_roles` | Roles are per membership, not per user. |
| role → permissions | n : m via `role_permissions` | Six system roles (organization id NULL) are seeded by migration. |
| user → sessions | 1 : 0..n | Only the SHA-256 hash of the session token is stored. |
| organization → audit events | 1 : 0..n | Append-only (trigger forbids UPDATE/DELETE). |

## Catalog, suppliers and warehouses

```mermaid
erDiagram
  organizations ||--o{ products : owns
  product_categories |o--o{ products : groups
  product_categories |o--o{ product_categories : "parent of"
  products ||--|{ product_variants : "has SKUs"
  units_of_measure ||--o{ product_variants : "counts"
  organizations ||--o{ suppliers : owns
  suppliers ||--o{ supplier_contacts : has
  suppliers ||--o{ supplier_products : offers
  product_variants ||--o{ supplier_products : "offered as"
  organizations ||--o{ warehouses : owns
  warehouses ||--o{ storage_locations : contains
  storage_locations |o--o{ storage_locations : "parent of"
```

| Relationship | Cardinality | Ownership / notes |
|---|---|---|
| product → SKUs (variants) | 1 : 1..n | A product is created with its first SKU. SKU code unique per organization, upper-case, immutable. |
| category → products | 0..1 : n | Optional; category names unique per organization. |
| supplier ↔ SKU | n : m via `supplier_products` | Price (NUMERIC 18,4) + currency, lead time, minimum order quantity; at most one *preferred* supplier per SKU. |
| warehouse → locations | 1 : 0..n | Tree via `parent_id`, max depth 8, no cycles (trigger); location codes unique per warehouse. |

## Inventory, purchasing and sales

```mermaid
erDiagram
  product_variants ||--o{ inventory_balances : "stocked as"
  storage_locations ||--o{ inventory_balances : holds
  product_variants ||--o{ stock_movements : moves
  storage_locations ||--o{ stock_movements : "at"
  inventory_adjustments ||--|{ stock_movements : "creates"
  suppliers ||--o{ purchase_orders : receives
  warehouses ||--o{ purchase_orders : "delivered to"
  purchase_orders ||--|{ purchase_order_lines : contains
  product_variants ||--o{ purchase_order_lines : ordered
  purchase_orders ||--o{ goods_receipts : "received by"
  goods_receipts ||--|{ goods_receipt_lines : contains
  purchase_order_lines ||--o{ goods_receipt_lines : fulfils
  goods_receipt_lines ||--|| stock_movements : "posts"
  customers ||--o{ customer_addresses : has
  customers ||--o{ sales_orders : places
  customer_addresses |o--o{ sales_orders : "ships to"
  sales_orders ||--o{ sales_order_lines : contains
  product_variants ||--o{ sales_order_lines : requested
```

| Relationship | Cardinality | Ownership / notes |
|---|---|---|
| (SKU, location) → balance | 1 : 0..1 | One `inventory_balances` row per SKU and location; on hand, reserved, blocked are integers ≥ 0. |
| movement → source | n : 1 | `reference_type` + `reference_id` point to the goods receipt or adjustment that caused it. Immutable. |
| PO → lines | 1 : 0..n (≥ 1 to confirm) | One line per SKU per order. `quantity_received ≤ quantity_ordered` (check). |
| PO → receipts | 1 : 0..n | Each receipt line references one PO line and one storage location *of the PO's warehouse*. |
| customer → addresses | 1 : 0..n | Type billing or shipping; one default per type (partial unique index). |
| SO → lines | 1 : 0..n | One line per SKU per order; no link to inventory in V0.1. |
| document numbers | per organization and type | `document_sequences` gives gap-free `PO-`, `GR-`, `SO-` numbers. |

## Deletion and archival

- Master data that is referenced is **archived**, not deleted (products, SKUs, suppliers, warehouses, locations, customers).
- Ledger tables (`stock_movements`, `audit_events`) are never modified.
- Draft order lines can be deleted; orders themselves are cancelled, not deleted.
