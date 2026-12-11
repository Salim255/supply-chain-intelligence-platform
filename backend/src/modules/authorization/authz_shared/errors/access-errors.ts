import { DomainError } from '../../../../common/errors/domain-errors';

/** The session was created with a password that no longer meets the policy (403). */
export class PasswordChangeRequiredError extends DomainError {
  readonly code = 'FORBIDDEN' as const;
  constructor() {
    super('You must change your password before continuing', { reason: 'password_change_required' });
  }
}

/** The organization requires MFA for one of the user's roles and it is not enabled yet (403). */
export class MfaEnrollmentRequiredError extends DomainError {
  readonly code = 'FORBIDDEN' as const;
  constructor() {
    super('Your organization requires two-step verification. Set it up to continue.', {
      reason: 'mfa_enrollment_required',
    });
  }
}
