import { createHash } from 'node:crypto';
import type { TokenHasher } from '../contracts/token-hasher.contract';

export class Sha256TokenHasher implements TokenHasher {
  hash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }
}
