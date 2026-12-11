# REST API

Base path: **`/api/v1`**. JSON only. The interactive OpenAPI description (Swagger UI) is served at **`/api/docs`** when `SWAGGER_ENABLED=true` (default in development), for example <http://127.0.0.1:8002/api/docs>.

## Conventions

- **Authentication**: the `scip_session` cookie (see [authentication.md](authentication.md)). Unsafe methods (POST, PATCH, PUT, DELETE) also need the `X-XSRF-TOKEN` header. Angular does both automatically; with `curl`, first call `GET /auth/csrf` and keep a cookie jar.
- **Tenant**: the organization comes from the session; it is never a request parameter.
- **IDs**: UUIDs. Unknown or foreign-organization ids → `404`.
- **Validation**: unknown properties are rejected; DTOs are validated with class-validator.
- **Money**: decimal strings with up to 4 decimals (`"50.00"`, response `"5000.0000"`) plus a `currency` (ISO 4217). Never JSON numbers.
- **Quantities**: integers.
- **Dates**: timestamps are ISO-8601 UTC (`2026-12-11T03:33:40.076Z`); calendar dates are `YYYY-MM-DD`.
- **Lists**: `?page=1&pageSize=25` (max 100), `search=` (max 100 chars), plus filters per resource. Response:

  ```json
  { "items": [ … ], "page": 1, "pageSize": 25, "total": 42, "totalPages": 2 }
  ```

- **Errors** always have the same shape:

  ```json
  {
    "statusCode": 422,
    "error": "BUSINESS_RULE_VIOLATION",
    "message": "Line 1: cannot receive 41, only 40 remaining",
    "details": { "rule": "over_receipt", "lineNo": 1, "remaining": 40, "requested": 41 },
    "path": "/api/v1/purchase-orders/…/receipts",
    "timestamp": "2026-12-11T03:33:40.076Z"
  }
  ```

  | Status | `error` | When |
  |---|---|---|
  | 400 | `VALIDATION_FAILED` | Invalid payload or query (`details` lists the fields) |
  | 401 | `UNAUTHENTICATED` | No or expired session, wrong credentials |
  | 403 | `FORBIDDEN` | Missing permission or CSRF token mismatch |
  | 404 | `NOT_FOUND` | Unknown id, or one owned by another organization |
  | 409 | `CONFLICT` | Duplicate (SKU, code, operation id with another payload), referenced record, stale state |
  | 422 | `BUSINESS_RULE_VIOLATION` | A business rule refused the change (negative stock, over-receipt, not a draft …) |
  | 429 | `RATE_LIMITED` | Too many login attempts |

- **Idempotency**: `POST /inventory/adjustments` and `POST /purchase-orders/:id/receipts` require an `operationId` (UUID chosen by the client). Re-sending the same request returns the original result with `"replayed": true` and status 200; reusing the id with a different payload is `409`.

## Endpoints

Permission names are listed in [authentication.md](authentication.md#roles-and-permissions).

### System and authentication

| Method & path | Permission | Purpose |
|---|---|---|
| `GET /health` | public | Liveness + database check |
| `GET /auth/csrf` | public | Issue the `XSRF-TOKEN` cookie |
| `POST /auth/login` | public | `{email, password, remember?}` → session cookie |
| `POST /auth/logout` | signed in | Revoke the session |
| `GET /auth/me` | signed in | Current user, organization, roles, permissions |
| `POST /auth/change-password` | signed in | Change own password; revokes other sessions |
| `POST /auth/switch-organization` | signed in | Act in another organization the user belongs to |
| `GET/PATCH /profile`, `PATCH /profile/preferences` | signed in | Own profile, theme and locale preferences |

### Administration

| Method & path | Permission |
|---|---|
| `GET /users`, `GET /users/:id` | users.manage |
| `POST /users` (create or add existing account), `PATCH /users/:id/status`, `PATCH /users/:id/membership`, `PUT /users/:id/roles`, `POST /users/:id/reset-password` | users.manage |
| `GET /roles`, `GET /permissions` | roles.read |
| `GET /organizations`, `GET /organizations/current` | signed in |
| `PATCH /organizations/current` | organization.manage |
| `GET /audit-events` | audit.read |

### Catalog

| Method & path | Permission |
|---|---|
| `GET /units-of-measure`, `GET /product-categories` | products.read |
| `POST /units-of-measure`, `POST/PATCH/DELETE /product-categories[/:id]` | products.write |
| `GET /products`, `GET /products/:id`, `GET /variants`, `GET /variants/:id` | products.read |
| `POST /products` (with first SKU), `PATCH /products/:id`, `POST /products/:id/archive|activate`, `DELETE /products/:id` (only if unreferenced), `POST /products/:id/variants`, `PATCH /variants/:id`, `POST /variants/:id/archive|activate` | products.write |
| `GET /suppliers`, `GET /suppliers/:id` | suppliers.read |
| `POST /suppliers`, `PATCH /suppliers/:id`, `PATCH /suppliers/:id/status`, `POST/DELETE /suppliers/:id/contacts[/:contactId]`, `POST/PATCH/DELETE /suppliers/:id/products[/:supplierProductId]` | suppliers.write |
| `GET /warehouses`, `GET /warehouses/:id`, `GET /storage-locations?warehouseId=` | warehouses.read |
| `POST /warehouses`, `PATCH /warehouses/:id`, `POST /warehouses/:id/archive|activate`, `POST /warehouses/:id/locations`, `PATCH …/locations/:locationId`, `POST …/locations/:locationId/archive|activate` | warehouses.write |

### Inventory

| Method & path | Permission | Purpose |
|---|---|---|
| `GET /inventory/balances` | inventory.read | Stock per SKU and location; filters `productVariantId`, `warehouseId`, `storageLocationId`, `search`, `includeZero` |
| `GET /inventory/movements` | inventory.read | Ledger; filters SKU, warehouse, location, `movementType`, `referenceId`, `from`, `to` |
| `GET /inventory/reconciliation` | inventory.read | Compares balances with the ledger |
| `POST /inventory/adjustments` | inventory.adjust | `{operationId, kind: opening_stock|adjustment|issue, productVariantId, storageLocationId, quantity (signed), reason?}` |

### Purchasing

| Method & path | Permission |
|---|---|
| `GET /purchase-orders`, `GET /purchase-orders/:id`, `GET /goods-receipts`, `GET /goods-receipts/:id` | purchasing.read |
| `POST /purchase-orders`, `PATCH /purchase-orders/:id`, `POST/PATCH/DELETE /purchase-orders/:id/lines[/:lineId]`, `POST /purchase-orders/:id/confirm`, `POST /purchase-orders/:id/cancel` | purchasing.write |
| `POST /purchase-orders/:id/receipts` — `{operationId, notes?, lines: [{purchaseOrderLineId, quantity, storageLocationId}]}` | purchasing.receive |

### Customers and sales

| Method & path | Permission |
|---|---|
| `GET /customers`, `GET /customers/:id` | customers.read |
| `POST /customers`, `PATCH /customers/:id`, `PATCH /customers/:id/status`, `POST/PATCH/DELETE /customers/:id/addresses[/:addressId]` | customers.write |
| `GET /sales-orders`, `GET /sales-orders/:id` | sales.read |
| `POST /sales-orders`, `PATCH /sales-orders/:id`, `POST/PATCH/DELETE /sales-orders/:id/lines[/:lineId]`, `POST /sales-orders/:id/cancel` | sales.write |

### Dashboard

| Method & path | Permission | Purpose |
|---|---|---|
| `GET /dashboard` | dashboard.read | Sections `catalog`, `inventory`, `purchasing`, `sales`; each is `null` when the user lacks that area's read permission |

## Example with curl

```sh
B=http://127.0.0.1:8002/api/v1; J=$(mktemp)
curl -s -c $J $B/auth/csrf >/dev/null
X=$(awk '$6=="XSRF-TOKEN"{print $7}' $J)
curl -s -b $J -c $J -H "X-XSRF-TOKEN: $X" -H 'content-type: application/json' \
  -d '{"email":"admin@example.test","password":"<your password>"}' $B/auth/login
X=$(awk '$6=="XSRF-TOKEN"{print $7}' $J)   # new token bound to the session
curl -s -b $J "$B/inventory/balances?pageSize=5"
```
