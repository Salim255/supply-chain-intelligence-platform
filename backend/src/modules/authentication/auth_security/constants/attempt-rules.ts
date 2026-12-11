/** Kinds of attempts tracked in `authentication_attempts`. */
export type AttemptKind =
  | 'login'
  | 'mfa'
  | 'reauthenticate'
  | 'password_reset_request'
  | 'password_reset'
  | 'email_verification'
  | 'invitation';

/**
 * Thresholds per scope. `pair` = same subject from the same IP (catches one
 * attacker guessing one account), `subject` = the account from anywhere
 * (distributed guessing; higher so a single attacker cannot block it easily),
 * `ip` = one source trying many accounts (credential stuffing).
 */
export interface AttemptRule {
  windowSeconds: number;
  maxDelaySeconds: number;
  pair?: number;
  subject?: number;
  ip?: number;
}

export const FIFTEEN_MINUTES = 15 * 60;

/** Login rules derive from configuration; the others are fixed. */
export function attemptRule(kind: AttemptKind, loginThreshold: number, loginMaxDelaySeconds: number): AttemptRule {
  switch (kind) {
    case 'login':
      return {
        windowSeconds: FIFTEEN_MINUTES,
        maxDelaySeconds: loginMaxDelaySeconds,
        pair: loginThreshold,
        subject: loginThreshold * 4,
        ip: loginThreshold * 20,
      };
    case 'mfa':
    case 'reauthenticate':
      return { windowSeconds: FIFTEEN_MINUTES, maxDelaySeconds: FIFTEEN_MINUTES, subject: 5, ip: 50 };
    case 'password_reset_request':
      // Every request counts, successful or not: this limits mail flooding of one address.
      return { windowSeconds: FIFTEEN_MINUTES, maxDelaySeconds: FIFTEEN_MINUTES, subject: 3, ip: 20 };
    case 'password_reset':
    case 'email_verification':
    case 'invitation':
      // Token guessing is infeasible (256-bit tokens); this only bounds request floods.
      return { windowSeconds: FIFTEEN_MINUTES, maxDelaySeconds: FIFTEEN_MINUTES, subject: 5, ip: 20 };
  }
}
