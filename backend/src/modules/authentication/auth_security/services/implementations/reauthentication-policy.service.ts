import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../../../config/app-config';
import { CLOCK, type Clock } from '../../../auth_shared/contracts/clock.contract';
import { ReauthenticationRequiredError } from '../../../auth_shared/errors/auth-errors';
import type { AuthContext } from '../../../auth_shared/types/auth-context';
import type { ReauthenticationPolicy } from '../interfaces/reauthentication-policy.interface';

@Injectable()
export class WindowReauthenticationPolicy implements ReauthenticationPolicy {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  isRecent(ctx: AuthContext): boolean {
    const age = this.clock.now().getTime() - ctx.reauthenticatedAt.getTime();
    return age >= 0 && age <= this.config.AUTH_REAUTH_WINDOW_SECONDS * 1000;
  }

  assertRecent(ctx: AuthContext): void {
    if (!this.isRecent(ctx)) throw new ReauthenticationRequiredError();
  }
}
