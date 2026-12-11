/**
 * Log redaction helpers. Authentication flows carry secrets (passwords, one-time
 * tokens, TOTP codes, recovery codes). Request bodies are never logged; URLs are
 * logged without their query string, and structured values pass through
 * `redactSecrets` so that a mistake in a log statement cannot leak a credential.
 */
const SECRET_KEY = /pass(word)?|token|secret|code|otp|totp|recovery|hash|cookie|authorization|csrf/i;

export const REDACTED = '[REDACTED]';

/** Path only: query strings may contain tokens. */
export function redactUrl(url: string | undefined): string {
  if (!url) return '';
  const q = url.indexOf('?');
  return q === -1 ? url : `${url.slice(0, q)}?${REDACTED}`;
}

/** Deep copy with every secret-looking key replaced. */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redactSecrets(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) ? REDACTED : redactSecrets(v, depth + 1);
  }
  return out;
}
