import { createHash } from 'node:crypto';
import { ConflictError } from '../errors/domain-errors';

/** Canonical JSON (object keys sorted recursively) so equal payloads hash equally. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/** SHA-256 of the request payload, stored with an operation to detect reuse of an operation id. */
export function requestHash(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(payload)))
    .digest('hex');
}

/**
 * A repeated operation id is a safe retry only if the payload is identical;
 * otherwise the client reused an id for a different operation.
 */
export function assertSameRequest(storedHash: string, incomingHash: string): void {
  if (storedHash.trim() !== incomingHash) {
    throw new ConflictError('This operation id was already used for a different request', {
      reason: 'idempotency_key_reused',
    });
  }
}
