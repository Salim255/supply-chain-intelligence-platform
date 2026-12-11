/**
 * Raised by engine functions when an operation would break a business rule.
 * The engine is framework-independent: the application layer translates this
 * into an HTTP 422 response.
 */
export class RuleViolation extends Error {
  constructor(
    readonly rule: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'RuleViolation';
  }
}

export function assertInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RuleViolation('integer_quantity', `${label} must be a whole number`, { value });
  }
}
