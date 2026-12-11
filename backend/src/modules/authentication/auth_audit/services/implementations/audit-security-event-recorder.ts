import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../../../../audit/audit.service';
import type { SecurityEvent, SecurityEventRecorder } from '../../../auth_shared/contracts/security-event-recorder.contract';

/** Metadata keys that could carry secrets are refused outright (defence in depth; callers never pass them). */
const FORBIDDEN_KEY = /pass(word)?|token|secret|code|otp|totp|recovery|hash|cookie|csrf/i;

/**
 * Writes security events to the append-only audit trail as `auth.<type>`.
 * Pass the transaction's manager to make the event atomic with the change.
 */
@Injectable()
export class AuditSecurityEventRecorder implements SecurityEventRecorder {
  constructor(private readonly audit: AuditService) {}

  async record(event: SecurityEvent, manager?: EntityManager): Promise<void> {
    const metadata = { ...(event.metadata ?? {}) };
    for (const key of Object.keys(metadata)) {
      if (FORBIDDEN_KEY.test(key)) throw new Error(`Security event metadata key "${key}" is not allowed`);
    }
    if (event.sessionId) metadata.sessionId = event.sessionId;
    const subject = event.subjectUserId ?? event.userId ?? null;
    await this.audit.record(
      {
        action: `auth.${event.type}`,
        organizationId: event.organizationId ?? null,
        actorUserId: event.userId ?? null,
        entityType: subject ? 'user' : undefined,
        entityId: subject ?? undefined,
        summary: event.summary,
        metadata,
        ip: event.ip ?? null,
      },
      manager,
    );
  }
}
