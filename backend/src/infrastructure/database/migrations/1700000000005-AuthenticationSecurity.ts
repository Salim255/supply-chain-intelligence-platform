import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Authentication hardening (additive only: no existing row is changed or removed,
 * existing password hashes and sessions stay valid).
 *
 * - sessions: idle timeout, assurance level, re-authentication time, rotation and
 *   password-change flags, revocation reason, coarse device label, previous token
 *   hash (30-second grace after rotation for requests already in flight).
 * - users: email verification time.
 * - authentication_attempts: persisted rate-limit state (replaces the account lock).
 * - authentication_challenges: pending second-factor step; grants no access.
 * - password_reset_tokens, email_verification_tokens, invitations (+ roles),
 *   mfa_credentials, recovery_codes: single-use secrets stored as hashes only
 *   (TOTP seeds encrypted, see AesGcmEncryptionService).
 * - security_policies: per-organization MFA requirement for selected roles.
 * - notification_outbox: local delivery transport (no external email).
 * - permission purchasing.approve (confirming a purchase order).
 */
export class AuthenticationSecurity1700000000005 implements MigrationInterface {
  name = 'AuthenticationSecurity1700000000005';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE sessions
        ADD COLUMN idle_timeout_seconds integer NOT NULL DEFAULT 1800,
        ADD COLUMN assurance varchar(16) NOT NULL DEFAULT 'password',
        ADD COLUMN reauthenticated_at timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN password_change_required boolean NOT NULL DEFAULT false,
        ADD COLUMN rotation_required boolean NOT NULL DEFAULT false,
        ADD COLUMN revoke_reason varchar(32) NULL,
        ADD COLUMN device_label varchar(120) NULL,
        ADD COLUMN previous_token_hash char(64) NULL,
        ADD COLUMN rotated_at timestamptz NULL,
        ADD CONSTRAINT ck_sessions_assurance CHECK (assurance IN ('password', 'mfa')),
        ADD CONSTRAINT ck_sessions_idle_timeout CHECK (idle_timeout_seconds >= 60)`);
    await q.query(`CREATE INDEX ix_sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL`);
    await q.query(
      `CREATE INDEX ix_sessions_previous_token ON sessions (previous_token_hash) WHERE previous_token_hash IS NOT NULL`,
    );

    await q.query(`ALTER TABLE users ADD COLUMN email_verified_at timestamptz NULL`);

    await q.query(`
      CREATE TABLE authentication_attempts (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        kind varchar(24) NOT NULL,
        subject_hash char(64) NULL,
        ip varchar(64) NULL,
        succeeded boolean NOT NULL,
        occurred_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_authentication_attempts_kind CHECK (kind IN
          ('login', 'mfa', 'reauthenticate', 'password_reset_request', 'password_reset',
           'email_verification', 'invitation'))
      )`);
    await q.query(
      `CREATE INDEX ix_auth_attempts_subject ON authentication_attempts (kind, subject_hash, occurred_at DESC)`,
    );
    await q.query(`CREATE INDEX ix_auth_attempts_ip ON authentication_attempts (kind, ip, occurred_at DESC)`);
    await q.query(`CREATE INDEX ix_auth_attempts_time ON authentication_attempts (occurred_at)`);

    await q.query(`
      CREATE TABLE authentication_challenges (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        token_hash char(64) NOT NULL,
        kind varchar(16) NOT NULL DEFAULT 'mfa',
        remember boolean NOT NULL DEFAULT false,
        password_change_required boolean NOT NULL DEFAULT false,
        failed_attempts integer NOT NULL DEFAULT 0,
        ip varchar(64) NULL,
        user_agent varchar(300) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz NULL,
        CONSTRAINT uq_authentication_challenges_token UNIQUE (token_hash),
        CONSTRAINT ck_authentication_challenges_kind CHECK (kind IN ('mfa')),
        CONSTRAINT ck_authentication_challenges_expiry CHECK (expires_at > created_at)
      )`);
    await q.query(`CREATE INDEX ix_authentication_challenges_user ON authentication_challenges (user_id)`);
    await q.query(`CREATE INDEX ix_authentication_challenges_expires ON authentication_challenges (expires_at)`);

    await q.query(`
      CREATE TABLE password_reset_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        token_hash char(64) NOT NULL,
        requested_ip varchar(64) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz NULL,
        CONSTRAINT uq_password_reset_tokens_token UNIQUE (token_hash),
        CONSTRAINT ck_password_reset_tokens_expiry CHECK (expires_at > created_at)
      )`);
    await q.query(`CREATE INDEX ix_password_reset_tokens_user ON password_reset_tokens (user_id)`);

    await q.query(`
      CREATE TABLE email_verification_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        email varchar(254) NOT NULL,
        token_hash char(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz NULL,
        CONSTRAINT uq_email_verification_tokens_token UNIQUE (token_hash),
        CONSTRAINT ck_email_verification_tokens_expiry CHECK (expires_at > created_at)
      )`);
    await q.query(`CREATE INDEX ix_email_verification_tokens_user ON email_verification_tokens (user_id)`);

    await q.query(`
      CREATE TABLE mfa_credentials (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        type varchar(16) NOT NULL DEFAULT 'totp',
        status varchar(16) NOT NULL,
        secret_ciphertext text NOT NULL,
        last_used_step bigint NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        confirmed_at timestamptz NULL,
        CONSTRAINT uq_mfa_credentials_user_type UNIQUE (user_id, type),
        CONSTRAINT ck_mfa_credentials_type CHECK (type IN ('totp')),
        CONSTRAINT ck_mfa_credentials_status CHECK (status IN ('pending', 'active')),
        CONSTRAINT ck_mfa_credentials_confirmed CHECK ((status = 'active') = (confirmed_at IS NOT NULL))
      )`);

    await q.query(`
      CREATE TABLE recovery_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        code_hash char(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        used_at timestamptz NULL,
        CONSTRAINT uq_recovery_codes_user_code UNIQUE (user_id, code_hash)
      )`);

    await q.query(`
      CREATE TABLE invitations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
        email varchar(254) NOT NULL,
        token_hash char(64) NOT NULL,
        invited_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        last_sent_at timestamptz NOT NULL DEFAULT now(),
        send_count integer NOT NULL DEFAULT 1,
        accepted_at timestamptz NULL,
        accepted_user_id uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        revoked_at timestamptz NULL,
        CONSTRAINT uq_invitations_token UNIQUE (token_hash),
        CONSTRAINT ck_invitations_email_lowercase CHECK (email = lower(email)),
        CONSTRAINT ck_invitations_expiry CHECK (expires_at > created_at),
        CONSTRAINT ck_invitations_final_state CHECK (accepted_at IS NULL OR revoked_at IS NULL)
      )`);
    await q.query(`
      CREATE UNIQUE INDEX uq_invitations_open_email ON invitations (organization_id, email)
        WHERE accepted_at IS NULL AND revoked_at IS NULL`);
    await q.query(`
      CREATE TABLE invitation_roles (
        invitation_id uuid NOT NULL REFERENCES invitations (id) ON DELETE CASCADE,
        role_id uuid NOT NULL REFERENCES roles (id) ON DELETE RESTRICT,
        PRIMARY KEY (invitation_id, role_id)
      )`);

    await q.query(`
      CREATE TABLE security_policies (
        organization_id uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
        mfa_required_role_codes text[] NOT NULL DEFAULT '{}',
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NULL REFERENCES users (id) ON DELETE SET NULL
      )`);

    await q.query(`
      CREATE TABLE notification_outbox (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NULL REFERENCES organizations (id) ON DELETE CASCADE,
        user_id uuid NULL REFERENCES users (id) ON DELETE CASCADE,
        recipient varchar(254) NOT NULL,
        template varchar(32) NOT NULL,
        subject varchar(200) NOT NULL,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_notification_outbox_template CHECK (template IN
          ('password_reset', 'email_verification', 'invitation', 'security_alert'))
      )`);
    await q.query(`CREATE INDEX ix_notification_outbox_created ON notification_outbox (created_at DESC)`);
    await q.query(`CREATE INDEX ix_notification_outbox_recipient ON notification_outbox (recipient)`);

    await q.query(`
      INSERT INTO permissions (code, description)
      VALUES ('purchasing.approve', 'Confirm (approve) purchase orders')`);
    await q.query(`
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'purchasing.approve'
       WHERE r.organization_id IS NULL AND r.code IN ('organization_administrator', 'purchasing_manager')`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DELETE FROM role_permissions WHERE permission_id IN
        (SELECT id FROM permissions WHERE code = 'purchasing.approve')`);
    await q.query(`DELETE FROM permissions WHERE code = 'purchasing.approve'`);
    await q.query(`DROP TABLE notification_outbox`);
    await q.query(`DROP TABLE security_policies`);
    await q.query(`DROP TABLE invitation_roles`);
    await q.query(`DROP TABLE invitations`);
    await q.query(`DROP TABLE recovery_codes`);
    await q.query(`DROP TABLE mfa_credentials`);
    await q.query(`DROP TABLE email_verification_tokens`);
    await q.query(`DROP TABLE password_reset_tokens`);
    await q.query(`DROP TABLE authentication_challenges`);
    await q.query(`DROP TABLE authentication_attempts`);
    await q.query(`ALTER TABLE users DROP COLUMN email_verified_at`);
    await q.query(`DROP INDEX ix_sessions_previous_token`);
    await q.query(`DROP INDEX ix_sessions_user_active`);
    await q.query(`
      ALTER TABLE sessions
        DROP CONSTRAINT ck_sessions_idle_timeout,
        DROP CONSTRAINT ck_sessions_assurance,
        DROP COLUMN rotated_at,
        DROP COLUMN previous_token_hash,
        DROP COLUMN device_label,
        DROP COLUMN revoke_reason,
        DROP COLUMN rotation_required,
        DROP COLUMN password_change_required,
        DROP COLUMN reauthenticated_at,
        DROP COLUMN assurance,
        DROP COLUMN idle_timeout_seconds`);
  }
}
