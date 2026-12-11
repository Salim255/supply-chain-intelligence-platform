/** One-way password hashing (Argon2id). Implementations must be constant-cost per call. */
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  /** Spend the same work when no account exists, so timing does not reveal which emails are registered. */
  verifyDummy(password: string): Promise<void>;
  /** True when the hash was produced with weaker parameters than the current ones. */
  needsRehash(hash: string): boolean;
}

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');
