import { randomBytes, randomInt } from 'node:crypto';
import type { SecureTokenGenerator } from '../contracts/secure-token-generator.contract';

/** Crockford-style base32 without I, L, O, U: easy to read and type. */
const HUMAN_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export class NodeSecureTokenGenerator implements SecureTokenGenerator {
  token(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  humanCode(length: number): string {
    let code = '';
    // randomInt is uniform (rejection sampling), so there is no modulo bias.
    for (let i = 0; i < length; i++) code += HUMAN_ALPHABET[randomInt(HUMAN_ALPHABET.length)];
    return code;
  }
}
