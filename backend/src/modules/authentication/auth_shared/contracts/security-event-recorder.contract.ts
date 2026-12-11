import type { EntityManager } from 'typeorm';
import type { SecurityEventType } from '../constants/security-events';

export interface SecurityEvent {
  type: SecurityEventType;
  userId?: string | null;
  organizationId?: string | null;
  /** The account the event is about when it differs from the actor (e.g. admin revokes a user's session). */
  subjectUserId?: string | null;
  sessionId?: string | null;
  ip?: string | null;
  summary?: string;
  /** Never secrets: keys that look like passwords, tokens or codes are rejected. */
  metadata?: Record<string, string | number | boolean | null>;
}

/** Append-only security event log (backed by audit_events). */
export interface SecurityEventRecorder {
  record(event: SecurityEvent, manager?: EntityManager): Promise<void>;
}

export const SECURITY_EVENT_RECORDER = Symbol('SECURITY_EVENT_RECORDER');
