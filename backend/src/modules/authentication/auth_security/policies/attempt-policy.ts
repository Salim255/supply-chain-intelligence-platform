/**
 * Progressive, bounded delays for repeated failures (pure, framework-free).
 *
 * Below the threshold nothing happens. From the threshold on, each further
 * failure doubles the wait (1 s, 2 s, 4 s, …) up to `maxDelaySeconds`. Failures
 * older than the window no longer count. There is no permanent lock, so an
 * attacker cannot disable an account for long, and a legitimate user is never
 * locked out for more than the cap.
 */
export interface ScopeStats {
  failures: number;
  lastFailureAt: Date | null;
}

export interface ScopeRule {
  threshold: number;
}

export function retryAfterSeconds(stats: ScopeStats, threshold: number, maxDelaySeconds: number, now: Date): number {
  if (!stats.lastFailureAt || stats.failures < threshold) return 0;
  const delay = Math.min(2 ** (stats.failures - threshold), maxDelaySeconds);
  const remainingMs = stats.lastFailureAt.getTime() + delay * 1000 - now.getTime();
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}
