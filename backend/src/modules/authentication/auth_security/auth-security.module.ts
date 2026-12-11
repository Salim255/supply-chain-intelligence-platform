import { Module } from '@nestjs/common';
import { AUTH_SECURITY_PROVIDERS } from './dependencies/auth-security.providers';
import { CsrfGuard } from './guards/csrf.guard';
import { OriginGuard } from './guards/origin.guard';
import { ATTEMPT_LIMITER } from './services/interfaces/attempt-limiter.interface';
import { REAUTHENTICATION_POLICY } from './services/interfaces/reauthentication-policy.interface';

@Module({
  providers: [...AUTH_SECURITY_PROVIDERS, OriginGuard, CsrfGuard],
  exports: [ATTEMPT_LIMITER, REAUTHENTICATION_POLICY, OriginGuard, CsrfGuard],
})
export class AuthSecurityModule {}
