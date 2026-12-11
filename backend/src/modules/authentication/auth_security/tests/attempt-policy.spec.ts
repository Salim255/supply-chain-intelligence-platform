import { retryAfterSeconds } from '../policies/attempt-policy';

describe('attempt policy (progressive, bounded delays)', () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const ago = (s: number) => new Date(now.getTime() - s * 1000);

  it('does nothing below the threshold', () => {
    expect(retryAfterSeconds({ failures: 4, lastFailureAt: ago(0) }, 5, 900, now)).toBe(0);
  });

  it('doubles the wait for every failure beyond the threshold', () => {
    expect(retryAfterSeconds({ failures: 5, lastFailureAt: ago(0) }, 5, 900, now)).toBe(1);
    expect(retryAfterSeconds({ failures: 6, lastFailureAt: ago(0) }, 5, 900, now)).toBe(2);
    expect(retryAfterSeconds({ failures: 9, lastFailureAt: ago(0) }, 5, 900, now)).toBe(16);
  });

  it('never exceeds the cap (no permanent lockout)', () => {
    expect(retryAfterSeconds({ failures: 40, lastFailureAt: ago(0) }, 5, 900, now)).toBe(900);
  });

  it('counts the wait from the last failure', () => {
    expect(retryAfterSeconds({ failures: 9, lastFailureAt: ago(10) }, 5, 900, now)).toBe(6);
    expect(retryAfterSeconds({ failures: 9, lastFailureAt: ago(20) }, 5, 900, now)).toBe(0);
  });
});
