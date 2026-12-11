import type { AttemptKind } from '../../constants/attempt-rules';

/**
 * Persistent (PostgreSQL) attempt limiting. `subject` is a normalized identifier
 * (email, user id); only its hash is stored. Unknown and known subjects are
 * treated identically so the limiter cannot be used to enumerate accounts.
 */
export interface AttemptLimiter {
  /** Throws RateLimitedError (429 + Retry-After) while a restriction applies. */
  assertAllowed(kind: AttemptKind, subject: string | null, ip?: string): Promise<void>;
  recordFailure(kind: AttemptKind, subject: string | null, ip?: string): Promise<void>;
  /** Clears the pair and subject counters for this subject (failures before it stop counting). */
  recordSuccess(kind: AttemptKind, subject: string | null, ip?: string): Promise<void>;
}

export const ATTEMPT_LIMITER = Symbol('ATTEMPT_LIMITER');
