# Authentication audit and migration plan

Audit of the V0.1 authentication and authorization code (commit `6334c9d`), the baseline before restructuring, and the incremental plan.

## Baseline

Full verified run on commit `6334c9d` (unchanged code), 2026-12-11:

| Suite | Result |
|---|---|
| Backend unit (Jest) | 7 suites, 37 passed |
| Backend integration (Supertest + PostgreSQL `scip_test`) | 4 suites, 70 passed (21 of them in `authentication.e2e-spec.ts`) |
| Frontend unit (Karma) | 24 passed |
| Playwright regression suite | 9 passed |
| §21 acceptance (fresh `scip_e2e`, backend restart) | passed |
| Lint | clean |

## What exists

| Concern | Current implementation |
|---|---|
| Module layout | `modules/authentication` (one `AuthService`, one `AuthController`, `SessionService`, three global guards) and `modules/identity` (users, roles, profile, `PasswordHasher`) |
| Passwords | Argon2id (19 MiB, t=2, p=1) behind a `PASSWORD_HASHER` token; dummy verification for unknown emails; policy 12–128 chars **with letter + digit composition rule**, no blocklist |
| Sessions | Opaque 32-byte token, SHA-256 hash stored, PostgreSQL store, HttpOnly + SameSite=Lax cookie, **absolute expiry only**, `last_seen_at` throttled to 1/min, CSRF token stored per session |
| CSRF | Double-submit before login; session-bound header check after login; constant-time compare. **No Origin/Referer validation** |
| Login protection | In-memory per-IP throttler (`@nestjs/throttler`, lost on restart); per-account counter that **locks for 15 min after 5 failures** (anyone can lock out a known email) |
| Revocation | Logout (current), password change (others), account disable (all), admin reset (all). **No session list, no selective revoke, no rotation on privilege change** |
| Accounts | Created by an administrator with an initial password. **No invitations, no password reset, no email verification, no MFA, no recovery codes** |
| Authorization | `PermissionsGuard` with `@RequirePermissions`; tenant from session; 20 permissions, 6 roles. Routes without a decorator are open to **any signed-in user** (allow-by-default for authenticated users) |
| Audit | `audit_events` append-only (trigger), metadata keys `password|token|hash|secret` rejected |
| HTTP | Helmet **with CSP disabled**, global ValidationPipe (whitelist + forbid), default body limit, CORS limited to the dev origin, `trust proxy=loopback` |
| Angular | `core/auth/AuthService` (signals, single state), guards, interceptor (401 → login), `features/login`, password change inside `features/settings/profile` |

## Weaknesses to fix

1. Lockout is a denial-of-service lever and per-IP throttling is in memory → persisted attempt log with **bounded progressive delays** per account and per IP.
2. No idle timeout; no rotation after privilege change (organization switch, role change) → idle + absolute expiry, rotation.
3. No Origin validation for unsafe requests → add, using an explicit allow-list.
4. Password composition rule contradicts current guidance → 15+ chars (password-only), max 128, offline blocklist, no composition rules.
5. Missing capabilities: invitations, reset, verification, MFA (TOTP), recovery codes, session management, reauthentication.
6. Allow-by-default for authenticated routes → deny-by-default: every non-public route must declare permissions or explicitly `@Authenticated()`.
7. CSP disabled → strict CSP for API responses; documented CSP for the SPA host.
8. One large `AuthService` mixing login, logout, password, organization switch and `/me` → actor/action modules.
9. Duplicated hashing helpers (`hashToken`, `generateToken` in the session service) → `auth_shared` contracts.

## Decisions

- **Existing users and data are preserved.** All schema changes are additive migrations; no table is dropped or rewritten. Existing password hashes stay valid. Existing passwords shorter than 15 characters keep working; when such a user signs in without MFA, the session is marked **password change required** and business APIs answer 403 until the password is changed (the plaintext is only available at login, so this is the only safe moment to check).
- **`audit_events` remains the single authentication-event store** (the spec's `AuthenticationEvent`); a separate `authentication_attempts` table holds rate-limit state because it is mutable and short-lived.
- **Libraries**: Argon2id (`argon2`, present); TOTP via `otpauth` (MIT, maintained); common-password blocklist from `@zxcvbn-ts/language-common` (offline dictionary); QR codes via `qrcode` (SVG, server-side); AES-256-GCM from Node's `crypto` for TOTP secrets. No custom cryptography.
- **Admin-created accounts remain available** (existing feature and tests) alongside invitations; the admin UI prefers invitations.
- **Permissions**: existing codes are kept (renaming would touch every business module). Added: `purchasing.approve` (confirming a purchase order now needs it, separating approval from editing). `inventory.reserve` is not added because nothing reserves stock yet; deny-by-default makes adding it later safe.
- **Email**: a `NotificationSender` contract with a PostgreSQL outbox implementation; a development-only preview endpoint, disabled in production and restricted to loopback. Optional SMTP is not implemented (no offline SMTP server is available to test against).

## Plan

| Milestone | Content | Gate |
|---|---|---|
| A. Structure | `auth_shared` contracts and implementations; actor modules for session, login, logout, password, security, audit; facade; `core/routing`; `authorization/` with guards and catalogue. **No behaviour change.** | All baseline suites green |
| B. Sessions & protection | Migration: session idle/absolute expiry, metadata, assurance level, reauthentication time; `authentication_attempts`; rotation on login and privilege change; session list/revoke; Origin check; CSP; password policy 15/128/blocklist; deny-by-default | Existing + new integration tests |
| C. Outbox, reset, verification | `notification_outbox`, `password_reset_tokens`, `email_verification_tokens`; actors `auth_password_reset`, `auth_email_verification`; dev preview | Integration tests incl. concurrent token use |
| D. Invitations & signup | `invitations`; actors `auth_invitation`, `auth_signup`; escalation rules | Integration tests |
| E. MFA & recovery | `mfa_credentials`, `recovery_codes`, `authentication_challenges`, organization security policy; actors `auth_mfa`, `auth_recovery`; challenge-gated login | Unit + integration tests (replay, bypass) |
| F. Angular | `features/authentication/*`, `features/account/*`, centralized state | Karma + build |
| G. End-to-end & docs | Playwright flows; `docs/authentication/*`; acceptance run | Full suite + acceptance |
