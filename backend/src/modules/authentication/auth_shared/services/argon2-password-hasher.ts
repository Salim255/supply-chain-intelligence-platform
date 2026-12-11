import * as argon2 from 'argon2';
import type { PasswordHasher } from '../contracts/password-hasher.contract';

export interface Argon2Parameters {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

/** OWASP baseline for Argon2id: 19 MiB, t=2, p=1. Hosts with more memory should raise memoryCost. */
export const ARGON2_BASELINE: Argon2Parameters = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export class Argon2PasswordHasher implements PasswordHasher {
  private dummyHash?: Promise<string>;

  constructor(private readonly params: Argon2Parameters = ARGON2_BASELINE) {}

  private options(): argon2.Options & { raw?: false } {
    return { type: argon2.argon2id, ...this.params };
  }

  hash(password: string): Promise<string> {
    return argon2.hash(password, this.options());
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      // Malformed hash: treat as a failed verification, never as an error that reveals state.
      return false;
    }
  }

  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= argon2.hash('dummy-password-for-timing-equalisation-1', this.options());
    await this.verify(await this.dummyHash, password);
  }

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, this.options());
  }
}
