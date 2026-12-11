import type { AuthContext } from '../../../auth_shared/types/auth-context';

/** "Recent re-authentication": sensitive changes need a password or second-factor check within a window. */
export interface ReauthenticationPolicy {
  isRecent(ctx: AuthContext): boolean;
  /** Throws ReauthenticationRequiredError (403, reason reauthentication_required). */
  assertRecent(ctx: AuthContext): void;
}

export const REAUTHENTICATION_POLICY = Symbol('REAUTHENTICATION_POLICY');
