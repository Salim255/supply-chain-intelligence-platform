import type { Provider } from '@nestjs/common';
import { ATTEMPT_LIMITER } from '../services/interfaces/attempt-limiter.interface';
import { REAUTHENTICATION_POLICY } from '../services/interfaces/reauthentication-policy.interface';
import { PostgresAttemptLimiter } from '../services/implementations/postgres-attempt-limiter';
import { WindowReauthenticationPolicy } from '../services/implementations/reauthentication-policy.service';

export const AUTH_SECURITY_PROVIDERS: Provider[] = [
  { provide: ATTEMPT_LIMITER, useClass: PostgresAttemptLimiter },
  { provide: REAUTHENTICATION_POLICY, useClass: WindowReauthenticationPolicy },
];
