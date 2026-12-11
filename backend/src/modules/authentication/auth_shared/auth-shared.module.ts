import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app-config';
import { CLOCK } from './contracts/clock.contract';
import { ENCRYPTION_SERVICE } from './contracts/encryption-service.contract';
import { PASSWORD_HASHER } from './contracts/password-hasher.contract';
import { SECURE_TOKEN_GENERATOR } from './contracts/secure-token-generator.contract';
import { TOKEN_HASHER } from './contracts/token-hasher.contract';
import { AesGcmEncryptionService } from './services/aes-gcm-encryption.service';
import { Argon2PasswordHasher } from './services/argon2-password-hasher';
import { NodeSecureTokenGenerator } from './services/node-secure-token-generator';
import { Sha256TokenHasher } from './services/sha256-token-hasher';
import { SystemClock } from './services/system-clock';

/**
 * Authentication primitives used by every actor (and by identity provisioning).
 * Global because hashing and token generation are needed across modules; it
 * holds only these primitives, nothing else.
 */
@Global()
@Module({
  providers: [
    {
      provide: PASSWORD_HASHER,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) =>
        new Argon2PasswordHasher({
          memoryCost: c.ARGON2_MEMORY_KIB,
          timeCost: c.ARGON2_TIME_COST,
          parallelism: c.ARGON2_PARALLELISM,
        }),
    },
    { provide: SECURE_TOKEN_GENERATOR, useClass: NodeSecureTokenGenerator },
    { provide: TOKEN_HASHER, useClass: Sha256TokenHasher },
    { provide: CLOCK, useClass: SystemClock },
    {
      provide: ENCRYPTION_SERVICE,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => new AesGcmEncryptionService(c.AUTH_ENCRYPTION_KEYS),
    },
  ],
  exports: [PASSWORD_HASHER, SECURE_TOKEN_GENERATOR, TOKEN_HASHER, CLOCK, ENCRYPTION_SERVICE],
})
export class AuthSharedModule {}
