/**
 * Hashes high-entropy secrets (session tokens, one-time tokens, recovery codes)
 * for storage and lookup. A fast hash is appropriate because the inputs carry at
 * least 80 bits of entropy; passwords use PasswordHasher instead.
 */
export interface TokenHasher {
  hash(token: string): string;
}

export const TOKEN_HASHER = Symbol('TOKEN_HASHER');
