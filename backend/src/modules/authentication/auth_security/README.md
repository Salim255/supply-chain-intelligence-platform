# auth_security

| Capability | Contract / class |
|---|---|
| Persistent attempt limiting (login, MFA, re-authentication, reset, verification, invitation) | `AttemptLimiter` (`ATTEMPT_LIMITER`) → `PostgresAttemptLimiter` |
| Progressive bounded delays | `policies/attempt-policy.ts` (pure) |
| Recent re-authentication | `ReauthenticationPolicy` (`REAUTHENTICATION_POLICY`) |
| Origin validation for unsafe requests | `OriginGuard` (global) |
| CSRF (session-bound, double-submit before login) | `CsrfGuard` (global) |

Invariants:
- No permanent lockout: waits double from 1 s and stop at the cap (`LOGIN_LOCK_MINUTES`).
- Only a SHA-256 hash of the subject (email / user id) is stored; known and unknown
  subjects are limited identically, so a 429 reveals nothing about account existence.
- Limits survive restarts (PostgreSQL). Redis is not used.
- The per-IP in-memory throttler on `POST /auth/login` remains as coarse flood control.
