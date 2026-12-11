import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 2: organizations, users, roles/permissions, sessions and the
 * immutable audit log. Seeds the permission catalogue and the six system roles.
 *
 * Migrations are immutable snapshots: the role/permission data is inlined here
 * on purpose instead of importing application constants.
 */
export class IdentitySchema1700000000001 implements MigrationInterface {
  name = 'IdentitySchema1700000000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE organizations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(32) NOT NULL,
        name varchar(200) NOT NULL,
        base_currency char(3) NOT NULL DEFAULT 'EUR',
        status varchar(16) NOT NULL DEFAULT 'active',
        is_synthetic boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_organizations_code UNIQUE (code),
        CONSTRAINT ck_organizations_code_format CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
        CONSTRAINT ck_organizations_currency CHECK (base_currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_organizations_status CHECK (status IN ('active', 'archived'))
      )`);

    await q.query(`
      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(254) NOT NULL,
        password_hash text NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'active',
        failed_login_count integer NOT NULL DEFAULT 0,
        locked_until timestamptz NULL,
        last_login_at timestamptz NULL,
        password_changed_at timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_users_email UNIQUE (email),
        CONSTRAINT ck_users_email_lowercase CHECK (email = lower(email)),
        CONSTRAINT ck_users_status CHECK (status IN ('active', 'disabled')),
        CONSTRAINT ck_users_failed_login_count CHECK (failed_login_count >= 0)
      )`);

    await q.query(`
      CREATE TABLE user_profiles (
        user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        full_name varchar(200) NOT NULL,
        job_title varchar(120) NULL,
        phone varchar(40) NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE user_preferences (
        user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        theme varchar(8) NOT NULL DEFAULT 'system',
        default_organization_id uuid NULL REFERENCES organizations (id) ON DELETE SET NULL,
        page_size integer NOT NULL DEFAULT 25,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_user_preferences_theme CHECK (theme IN ('light', 'dark', 'system')),
        CONSTRAINT ck_user_preferences_page_size CHECK (page_size BETWEEN 5 AND 100)
      )`);

    await q.query(`
      CREATE TABLE organization_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
        status varchar(16) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_organization_members_org_user UNIQUE (organization_id, user_id),
        CONSTRAINT ck_organization_members_status CHECK (status IN ('active', 'inactive'))
      )`);
    await q.query(`CREATE INDEX ix_organization_members_user ON organization_members (user_id)`);

    await q.query(`
      CREATE TABLE permissions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(64) NOT NULL,
        description varchar(200) NOT NULL,
        CONSTRAINT uq_permissions_code UNIQUE (code)
      )`);

    await q.query(`
      CREATE TABLE roles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        code varchar(64) NOT NULL,
        name varchar(120) NOT NULL,
        description varchar(300) NULL,
        is_system boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_roles_system_scope CHECK (is_system = (organization_id IS NULL))
      )`);
    // PostgreSQL 14 has no NULLS NOT DISTINCT: use a COALESCE expression index.
    await q.query(`
      CREATE UNIQUE INDEX uq_roles_scope_code
        ON roles (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), code)`);

    await q.query(`
      CREATE TABLE role_permissions (
        role_id uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
        permission_id uuid NOT NULL REFERENCES permissions (id) ON DELETE CASCADE,
        PRIMARY KEY (role_id, permission_id)
      )`);

    await q.query(`
      CREATE TABLE member_roles (
        member_id uuid NOT NULL REFERENCES organization_members (id) ON DELETE CASCADE,
        role_id uuid NOT NULL REFERENCES roles (id) ON DELETE RESTRICT,
        assigned_at timestamptz NOT NULL DEFAULT now(),
        assigned_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        PRIMARY KEY (member_id, role_id)
      )`);
    await q.query(`CREATE INDEX ix_member_roles_role ON member_roles (role_id)`);

    await q.query(`
      CREATE TABLE sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        token_hash char(64) NOT NULL,
        csrf_token varchar(64) NOT NULL,
        organization_id uuid NULL REFERENCES organizations (id) ON DELETE SET NULL,
        remember boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz NULL,
        ip varchar(64) NULL,
        user_agent varchar(300) NULL,
        CONSTRAINT uq_sessions_token_hash UNIQUE (token_hash),
        CONSTRAINT ck_sessions_expiry CHECK (expires_at > created_at)
      )`);
    await q.query(`CREATE INDEX ix_sessions_user ON sessions (user_id)`);
    await q.query(`CREATE INDEX ix_sessions_expires_at ON sessions (expires_at)`);

    await q.query(`
      CREATE TABLE audit_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        organization_id uuid NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        actor_user_id uuid NULL REFERENCES users (id) ON DELETE RESTRICT,
        action varchar(80) NOT NULL,
        entity_type varchar(60) NULL,
        entity_id varchar(64) NULL,
        summary varchar(300) NULL,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        ip varchar(64) NULL,
        occurred_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX ix_audit_events_org_time ON audit_events (organization_id, occurred_at DESC)`,
    );
    await q.query(`CREATE INDEX ix_audit_events_entity ON audit_events (entity_type, entity_id)`);

    // Immutable records: reject UPDATE and DELETE at the database level.
    await q.query(`
      CREATE FUNCTION scip_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION '% on % is not allowed: records are immutable', TG_OP, TG_TABLE_NAME
          USING ERRCODE = 'restrict_violation';
      END;
      $$`);
    await q.query(`
      CREATE TRIGGER trg_audit_events_immutable
        BEFORE UPDATE OR DELETE ON audit_events
        FOR EACH ROW EXECUTE FUNCTION scip_forbid_mutation()`);

    // --- Seed: permission catalogue -------------------------------------
    await q.query(`
      INSERT INTO permissions (code, description) VALUES
        ('dashboard.read', 'View the operations dashboard'),
        ('products.read', 'View products, SKUs, categories and units of measure'),
        ('products.write', 'Create and edit products, SKUs, categories and units of measure'),
        ('suppliers.read', 'View suppliers and supplier catalogs'),
        ('suppliers.write', 'Create and edit suppliers and supplier catalogs'),
        ('warehouses.read', 'View warehouses and storage locations'),
        ('warehouses.write', 'Create and edit warehouses and storage locations'),
        ('inventory.read', 'View inventory balances and stock movements'),
        ('inventory.adjust', 'Record opening stock, adjustments and stock issues'),
        ('purchasing.read', 'View purchase orders and goods receipts'),
        ('purchasing.write', 'Create, confirm and cancel purchase orders'),
        ('purchasing.receive', 'Record goods receipts against purchase orders'),
        ('customers.read', 'View customers'),
        ('customers.write', 'Create and edit customers'),
        ('sales.read', 'View sales orders'),
        ('sales.write', 'Create and edit draft sales orders'),
        ('users.manage', 'Create users, manage memberships and assign roles'),
        ('roles.read', 'View roles and permissions'),
        ('organization.manage', 'Edit organization settings'),
        ('audit.read', 'View the audit log')`);

    // --- Seed: system roles and their permissions --------------------------
    await q.query(`
      INSERT INTO roles (organization_id, code, name, description, is_system) VALUES
        (NULL, 'organization_administrator', 'Organization administrator', 'Full access to the organization, including users and settings', true),
        (NULL, 'inventory_manager', 'Inventory manager', 'Manages products, warehouses and inventory', true),
        (NULL, 'warehouse_operator', 'Warehouse operator', 'Receives goods and records stock movements', true),
        (NULL, 'purchasing_manager', 'Purchasing manager', 'Manages suppliers and purchase orders', true),
        (NULL, 'sales_operator', 'Sales operator', 'Manages customers and draft sales orders', true),
        (NULL, 'read_only_analyst', 'Read-only analyst', 'Read-only access to operational data', true)`);

    const matrix: Record<string, string[]> = {
      organization_administrator: [
        'dashboard.read',
        'products.read',
        'products.write',
        'suppliers.read',
        'suppliers.write',
        'warehouses.read',
        'warehouses.write',
        'inventory.read',
        'inventory.adjust',
        'purchasing.read',
        'purchasing.write',
        'purchasing.receive',
        'customers.read',
        'customers.write',
        'sales.read',
        'sales.write',
        'users.manage',
        'roles.read',
        'organization.manage',
        'audit.read',
      ],
      inventory_manager: [
        'dashboard.read',
        'products.read',
        'products.write',
        'suppliers.read',
        'warehouses.read',
        'warehouses.write',
        'inventory.read',
        'inventory.adjust',
        'purchasing.read',
        'purchasing.receive',
        'customers.read',
        'sales.read',
      ],
      warehouse_operator: [
        'dashboard.read',
        'products.read',
        'warehouses.read',
        'inventory.read',
        'inventory.adjust',
        'purchasing.read',
        'purchasing.receive',
      ],
      purchasing_manager: [
        'dashboard.read',
        'products.read',
        'suppliers.read',
        'suppliers.write',
        'warehouses.read',
        'inventory.read',
        'purchasing.read',
        'purchasing.write',
        'purchasing.receive',
      ],
      sales_operator: [
        'dashboard.read',
        'products.read',
        'warehouses.read',
        'inventory.read',
        'customers.read',
        'customers.write',
        'sales.read',
        'sales.write',
      ],
      read_only_analyst: [
        'dashboard.read',
        'products.read',
        'suppliers.read',
        'warehouses.read',
        'inventory.read',
        'purchasing.read',
        'customers.read',
        'sales.read',
      ],
    };
    for (const [role, perms] of Object.entries(matrix)) {
      await q.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY($2::text[])
         WHERE r.code = $1 AND r.organization_id IS NULL`,
        [role, perms],
      );
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE audit_events`);
    await q.query(`DROP FUNCTION scip_forbid_mutation()`);
    await q.query(`DROP TABLE sessions`);
    await q.query(`DROP TABLE member_roles`);
    await q.query(`DROP TABLE role_permissions`);
    await q.query(`DROP TABLE roles`);
    await q.query(`DROP TABLE permissions`);
    await q.query(`DROP TABLE organization_members`);
    await q.query(`DROP TABLE user_preferences`);
    await q.query(`DROP TABLE user_profiles`);
    await q.query(`DROP TABLE users`);
    await q.query(`DROP TABLE organizations`);
  }
}
