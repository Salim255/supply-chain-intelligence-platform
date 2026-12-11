import type { EntityManager } from 'typeorm';

export type NotificationTemplate =
  | 'password_reset'
  | 'email_verification'
  | 'invitation'
  | 'security_alert';

export interface OutgoingNotification {
  to: string;
  template: NotificationTemplate;
  subject: string;
  /** Plain-text body; may contain a one-time link. Never logged. */
  body: string;
  userId?: string | null;
  organizationId?: string | null;
}

/**
 * Delivery transport. V0.1 implements a PostgreSQL outbox (no external email);
 * an SMTP transport can implement the same contract later.
 */
export interface NotificationSender {
  /** Pass the transaction's manager so the message is stored only if the change commits. */
  send(message: OutgoingNotification, manager?: EntityManager): Promise<void>;
}

export const NOTIFICATION_SENDER = Symbol('NOTIFICATION_SENDER');
