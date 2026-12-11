/** Cryptographically secure random values (CSPRNG only). */
export interface SecureTokenGenerator {
  /** URL-safe opaque token with `bytes` bytes of entropy (default 32 = 256 bits). */
  token(bytes?: number): string;
  /** Human-typable code from an unambiguous base32 alphabet, e.g. recovery codes. */
  humanCode(length: number): string;
}

export const SECURE_TOKEN_GENERATOR = Symbol('SECURE_TOKEN_GENERATOR');
