import { normalizeEmail, passwordPolicyViolations } from './password-policy';

describe('password policy', () => {
  it('accepts a long password with letters and digits', () => {
    expect(passwordPolicyViolations('Correct-Horse-42')).toEqual([]);
  });

  it.each([
    ['short1', /at least 12/],
    ['no-digits-in-this-one', /digit/],
    ['123456789012345', /letter/],
  ])('rejects %s', (password, message) => {
    expect(passwordPolicyViolations(password).join(' ')).toMatch(message);
  });

  it('rejects a password equal to the email', () => {
    expect(passwordPolicyViolations('user1@example.test', 'USER1@example.test').join(' ')).toMatch(/email/);
  });

  it('normalises email addresses', () => {
    expect(normalizeEmail('  Admin@Example.TEST ')).toBe('admin@example.test');
  });
});
