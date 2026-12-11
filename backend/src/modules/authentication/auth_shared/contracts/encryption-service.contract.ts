/**
 * Authenticated encryption for secrets stored at rest (TOTP seeds).
 * `context` is bound as associated data: a ciphertext copied to another row
 * (another user, another purpose) fails to decrypt.
 */
export interface EncryptionService {
  readonly available: boolean;
  encrypt(plaintext: string, context: string): string;
  decrypt(ciphertext: string, context: string): string;
}

export const ENCRYPTION_SERVICE = Symbol('ENCRYPTION_SERVICE');
