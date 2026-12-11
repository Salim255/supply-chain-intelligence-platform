import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  /** Spend comparable time when the user does not exist (prevents account enumeration by timing). */
  verifyDummy(password: string): Promise<void>;
}

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

/** OWASP-recommended Argon2id parameters (19 MiB, t=2, p=1). */
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} satisfies argon2.HashOptions;

@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2.hash(password, ARGON2_OPTIONS);
  }

  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= argon2.hash('dummy-password-for-timing-equalisation-1', ARGON2_OPTIONS);
    await this.verify(await this.dummyHash, password);
  }
}
