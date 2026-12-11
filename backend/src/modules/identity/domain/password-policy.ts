/**
 * Password policy (domain rule, framework-independent).
 * 12–128 characters, at least one letter and one digit, not equal to the email.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export function passwordPolicyViolations(password: string, email?: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters long`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    problems.push(`Password must be at most ${PASSWORD_MAX_LENGTH} characters long`);
  }
  if (!/[A-Za-z]/.test(password)) problems.push('Password must contain at least one letter');
  if (!/\d/.test(password)) problems.push('Password must contain at least one digit');
  if (email && password.toLowerCase() === email.toLowerCase()) {
    problems.push('Password must not be the same as the email address');
  }
  return problems;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
