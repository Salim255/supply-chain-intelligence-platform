import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { EncryptionService } from '../contracts/encryption-service.contract';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const FORMAT = 'v1';

interface Key {
  id: string;
  key: Buffer;
}

/**
 * AES-256-GCM (Node's OpenSSL binding; no custom cryptography).
 * Ciphertext format: `v1.<keyId>.<iv>.<tag>.<ciphertext>` (base64url parts).
 * The key id allows rotation: new data is encrypted with the first key,
 * existing data stays readable while older keys remain configured.
 */
export class AesGcmEncryptionService implements EncryptionService {
  private readonly keys: Key[];

  constructor(keyRing: string | undefined) {
    this.keys = (keyRing ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const [id, encoded] = entry.split(':');
        const key = Buffer.from(encoded, encoded.includes('-') || encoded.includes('_') ? 'base64url' : 'base64');
        if (key.length !== 32) throw new Error(`Encryption key "${id}" must be 32 bytes`);
        return { id, key };
      });
  }

  get available(): boolean {
    return this.keys.length > 0;
  }

  encrypt(plaintext: string, context: string): string {
    const active = this.keys[0];
    if (!active) throw new Error('No encryption key configured (AUTH_ENCRYPTION_KEYS)');
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, active.key, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [FORMAT, active.id, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
  }

  decrypt(payload: string, context: string): string {
    const [format, keyId, iv, tag, ciphertext] = payload.split('.');
    if (format !== FORMAT) throw new Error('Unsupported ciphertext format');
    const key = this.keys.find((k) => k.id === keyId);
    if (!key) throw new Error(`Encryption key "${keyId}" is not configured`);
    const decipher = createDecipheriv(ALGORITHM, key.key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  }

  /** True when the value was encrypted with a key other than the active one (re-encrypt on next write). */
  needsReencryption(payload: string): boolean {
    return payload.split('.')[1] !== this.keys[0]?.id;
  }
}
