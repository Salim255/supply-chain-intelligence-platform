/**
 * Framework-independent application/domain errors. Services throw these;
 * the global exception filter translates them into HTTP responses.
 */
export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'BUSINESS_RULE_VIOLATION'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export abstract class DomainError extends Error {
  abstract readonly code: ErrorCode;
  constructor(
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {
  readonly code = 'NOT_FOUND' as const;
  constructor(entity: string, details?: Record<string, unknown>) {
    super(`${entity} not found`, details);
  }
}

export class ConflictError extends DomainError {
  readonly code = 'CONFLICT' as const;
}

/** A request that is well-formed but violates a business rule (HTTP 422). */
export class BusinessRuleError extends DomainError {
  readonly code = 'BUSINESS_RULE_VIOLATION' as const;
}

export class ValidationError extends DomainError {
  readonly code = 'VALIDATION_FAILED' as const;
}

export class UnauthenticatedError extends DomainError {
  readonly code = 'UNAUTHENTICATED' as const;
  constructor(message = 'Authentication required') {
    super(message);
  }
}

export class ForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN' as const;
  constructor(message = 'You do not have permission to perform this action') {
    super(message);
  }
}

/** Too many attempts; `retryAfterSeconds` becomes the Retry-After header (HTTP 429). */
export class RateLimitedError extends DomainError {
  readonly code = 'RATE_LIMITED' as const;
  constructor(
    message = 'Too many attempts. Please try again later.',
    readonly retryAfterSeconds?: number,
  ) {
    super(message, retryAfterSeconds ? { retryAfterSeconds } : undefined);
  }
}
