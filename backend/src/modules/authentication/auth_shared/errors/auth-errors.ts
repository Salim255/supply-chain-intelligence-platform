import { DomainError, UnauthenticatedError } from '../../../../common/errors/domain-errors';

/** Deliberately generic: never reveal whether the email exists, the password was wrong or the account is disabled. */
export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export class InvalidCredentialsError extends UnauthenticatedError {
  constructor() {
    super(INVALID_CREDENTIALS_MESSAGE);
  }
}

/** The operation needs a password or second-factor check within the re-authentication window (403). */
export class ReauthenticationRequiredError extends DomainError {
  readonly code = 'FORBIDDEN' as const;
  constructor() {
    super('Please confirm your password to continue', { reason: 'reauthentication_required' });
  }
}

export { MfaEnrollmentRequiredError, PasswordChangeRequiredError } from '../../../authorization/authz_shared';
