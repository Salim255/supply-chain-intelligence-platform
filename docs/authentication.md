# Authentication and authorization

Real accounts and server-side sessions only: no mock authentication, no tokens in browser storage.

## Login and session flow

```mermaid
sequenceDiagram
  actor U as User
  participant A as Angular
  participant API as NestJS /api/v1/auth
  participant DB as PostgreSQL
  A->>API: GET /auth/csrf
  API-->>A: Set-Cookie XSRF-TOKEN (readable)
  U->>A: email + password (+ remember this device)
  A->>API: POST /auth/login, header X-XSRF-TOKEN
  API->>API: per-IP rate limit, DTO validation
  API->>DB: load user (email stored lower-case), check status and lock
  API->>API: Argon2id verify (a dummy hash is verified for unknown emails, so timing does not reveal accounts)
  alt wrong password
    API->>DB: failed_login_count + 1 (lock after 5 for 15 min), audit event
    API-->>A: 401 "Invalid email or password" (generic)
  else success
    API->>DB: INSERT session (SHA-256(token), csrf_token, expires_at), audit event
    API-->>A: Set-Cookie scip_session (HttpOnly, SameSite=Lax) + new XSRF-TOKEN
  end
  A->>API: GET /auth/me → user, organization, roles, permissions
  Note over A,API: every later request carries the cookie automatically;<br/>POST/PATCH/PUT/DELETE also send X-XSRF-TOKEN
  U->>A: Sign out
  A->>API: POST /auth/logout → session revoked in the database, cookies cleared
```

## Sessions

| Property | Value |
|---|---|
| Token | 32 random bytes, base64url, sent only as the `scip_session` cookie |
| Storage | Only `SHA-256(token)` is stored in `sessions`; a database leak does not reveal usable tokens |
| Cookie flags | `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `COOKIE_SECURE=true` (set it behind HTTPS) |
| Lifetime | `SESSION_TTL_SECONDS` (8 h, browser-session cookie); with "remember this device" `SESSION_REMEMBER_TTL_SECONDS` (14 days, persistent cookie) |
| Validation per request | not revoked, `expires_at > now()`, user active, membership active |
| Revocation | logout; password change (other sessions); account disabled (all sessions); password reset by an administrator |
| Organization | A session acts in one organization; `POST /auth/switch-organization` changes it only for organizations the user belongs to |

The Angular app restores the session on reload by calling `/auth/me`; nothing is kept in `localStorage` or `sessionStorage` (a Playwright test checks this).

## CSRF protection

Double-submit cookie, bound to the session once logged in:

- `XSRF-TOKEN` is a readable cookie; Angular's `HttpClient` copies it into the `X-XSRF-TOKEN` header on unsafe requests.
- Before login the header must equal the cookie; after login it must equal the CSRF token stored **with the session** (compared in constant time). A token from another session is rejected.
- `SameSite=Lax` on both cookies adds a second layer.

## Passwords

- Argon2id (`memoryCost` 19 MiB, `timeCost` 2, parallelism 1 — the OWASP baseline).
- Policy: at least 12 characters with letters and digits; maximum 128.
- Passwords, password hashes and session tokens are never logged or returned by the API. Validation errors never echo the password.
- Five failed attempts lock the account for 15 minutes (`LOGIN_MAX_FAILED_ATTEMPTS`, `LOGIN_LOCK_MINUTES`); the login route is rate limited per IP (`LOGIN_RATE_LIMIT_PER_MINUTE`, default 10).

## Authorization (RBAC + organization)

Three global guards run in order on every route: `SessionAuthGuard` → `CsrfGuard` → `PermissionsGuard`. Routes declare what they need with `@RequirePermissions(...)`; public routes (`/health`, `/auth/csrf`, `/auth/login`) are marked `@Public()`.

The tenant context (`organizationId`, `userId`, `permissions`) comes from the session, never from the request body. Every query filters by `organization_id`; a record of another organization answers **404**, so its existence is not revealed.

### Roles and permissions

| Permission | Org admin | Inventory mgr | Warehouse op. | Purchasing mgr | Sales op. | Read-only analyst |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| dashboard.read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| products.read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| products.write | ✓ | ✓ | | | | |
| suppliers.read | ✓ | ✓ | | ✓ | | ✓ |
| suppliers.write | ✓ | | | ✓ | | |
| warehouses.read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| warehouses.write | ✓ | ✓ | | | | |
| inventory.read | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| inventory.adjust | ✓ | ✓ | ✓ | | | |
| purchasing.read | ✓ | ✓ | ✓ | ✓ | | ✓ |
| purchasing.write | ✓ | | | ✓ | | |
| purchasing.receive | ✓ | ✓ | ✓ | ✓ | | |
| customers.read | ✓ | ✓ | | | ✓ | ✓ |
| customers.write | ✓ | | | | ✓ | |
| sales.read | ✓ | ✓ | | | ✓ | ✓ |
| sales.write | ✓ | | | | ✓ | |
| users.manage, roles.read, organization.manage, audit.read | ✓ | | | | | |

The permission catalogue in the database is seeded by migration; an integration test asserts it equals the application's `Permission` constant. The last organization administrator cannot be removed or disabled.

The Angular app hides navigation entries and buttons the user may not use (`permissionGuard` on routes, `hasPermission()` in templates), but this is convenience only: the API enforces every permission.

## Bootstrap

The first organization and administrator are created with a development-only command that refuses to run when `APP_ENV=production`. The password comes from `BOOTSTRAP_ADMIN_PASSWORD` or a hidden terminal prompt and is never printed:

```sh
BOOTSTRAP_ADMIN_EMAIL=admin@example.test BOOTSTRAP_ADMIN_NAME="Dev Admin" \
BOOTSTRAP_ORG_CODE=DEMO BOOTSTRAP_ORG_NAME="Demo Distribution (synthetic)" \
npm --prefix backend run bootstrap:admin
```

Further users are created by an administrator under **Administration → Users**.
