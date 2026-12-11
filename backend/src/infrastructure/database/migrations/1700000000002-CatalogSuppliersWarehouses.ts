import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 4: product catalog, suppliers, warehouses and storage locations.
 *
 * Tenant isolation is enforced by the database: every tenant table carries
 * organization_id and child rows reference parents through composite foreign
 * keys (organization_id, parent_id) -> parent (organization_id, id), so a row
 * can never point at another organization's data.
 */
export class CatalogSuppliersWarehouses1700000000002 implements MigrationInterface {
  name = 'CatalogSuppliersWarehouses1700000000002';

  public async up(q: QueryRunner): Promise<void> {
    // --- Units of measure -------------------------------------------------
    await q.query(`
      CREATE TABLE units_of_measure (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        code varchar(16) NOT NULL,
        name varchar(60) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_units_of_measure_org_code UNIQUE (organization_id, code),
        CONSTRAINT uq_units_of_measure_org_id UNIQUE (organization_id, id),
        CONSTRAINT ck_units_of_measure_code CHECK (code ~ '^[A-Z0-9]{1,16}$')
      )`);

    // --- Product categories ----------------------------------------------
    await q.query(`
      CREATE TABLE product_categories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        name varchar(120) NOT NULL,
        description varchar(500) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_product_categories_org_id UNIQUE (organization_id, id),
        CONSTRAINT ck_product_categories_name CHECK (length(trim(name)) > 0)
      )`);
    await q.query(
      `CREATE UNIQUE INDEX uq_product_categories_org_name ON product_categories (organization_id, lower(name))`,
    );

    // --- Products ------------------------------------------------------------
    await q.query(`
      CREATE TABLE products (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        category_id uuid NULL,
        name varchar(200) NOT NULL,
        description text NULL,
        brand varchar(120) NULL,
        status varchar(16) NOT NULL DEFAULT 'active',
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_products_org_id UNIQUE (organization_id, id),
        CONSTRAINT fk_products_category FOREIGN KEY (organization_id, category_id)
          REFERENCES product_categories (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_products_status CHECK (status IN ('active', 'archived')),
        CONSTRAINT ck_products_name CHECK (length(trim(name)) > 0)
      )`);
    await q.query(`CREATE INDEX ix_products_org_name ON products (organization_id, lower(name))`);
    await q.query(`CREATE INDEX ix_products_category ON products (category_id)`);

    // --- Product variants (SKUs) --------------------------------------------
    await q.query(`
      CREATE TABLE product_variants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        product_id uuid NOT NULL,
        sku varchar(64) NOT NULL,
        name varchar(200) NOT NULL,
        unit_of_measure_id uuid NOT NULL,
        barcode varchar(64) NULL,
        attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
        status varchar(16) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_product_variants_org_sku UNIQUE (organization_id, sku),
        CONSTRAINT uq_product_variants_org_id UNIQUE (organization_id, id),
        CONSTRAINT fk_product_variants_product FOREIGN KEY (organization_id, product_id)
          REFERENCES products (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_product_variants_uom FOREIGN KEY (organization_id, unit_of_measure_id)
          REFERENCES units_of_measure (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_product_variants_sku CHECK (sku ~ '^[A-Z0-9][A-Z0-9._/-]{0,63}$'),
        CONSTRAINT ck_product_variants_status CHECK (status IN ('active', 'archived')),
        CONSTRAINT ck_product_variants_attributes CHECK (jsonb_typeof(attributes) = 'object')
      )`);
    await q.query(`CREATE INDEX ix_product_variants_product ON product_variants (product_id)`);

    // --- Suppliers ---------------------------------------------------------------
    await q.query(`
      CREATE TABLE suppliers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        code varchar(32) NOT NULL,
        name varchar(200) NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'active',
        email varchar(254) NULL,
        phone varchar(40) NULL,
        website varchar(200) NULL,
        address_line1 varchar(200) NULL,
        city varchar(120) NULL,
        country_code char(2) NULL,
        currency char(3) NOT NULL,
        payment_terms_days integer NOT NULL DEFAULT 30,
        notes text NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_suppliers_org_code UNIQUE (organization_id, code),
        CONSTRAINT uq_suppliers_org_id UNIQUE (organization_id, id),
        CONSTRAINT ck_suppliers_code CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
        CONSTRAINT ck_suppliers_status CHECK (status IN ('active', 'on_hold', 'archived')),
        CONSTRAINT ck_suppliers_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_suppliers_country CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
        CONSTRAINT ck_suppliers_payment_terms CHECK (payment_terms_days BETWEEN 0 AND 365)
      )`);
    await q.query(`CREATE INDEX ix_suppliers_org_name ON suppliers (organization_id, lower(name))`);

    await q.query(`
      CREATE TABLE supplier_contacts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        supplier_id uuid NOT NULL,
        name varchar(200) NOT NULL,
        role_title varchar(120) NULL,
        email varchar(254) NULL,
        phone varchar(40) NULL,
        is_primary boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_supplier_contacts_supplier FOREIGN KEY (organization_id, supplier_id)
          REFERENCES suppliers (organization_id, id) ON DELETE CASCADE
      )`);
    await q.query(`CREATE INDEX ix_supplier_contacts_supplier ON supplier_contacts (supplier_id)`);
    await q.query(
      `CREATE UNIQUE INDEX uq_supplier_contacts_primary ON supplier_contacts (supplier_id) WHERE is_primary`,
    );

    await q.query(`
      CREATE TABLE supplier_products (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        supplier_id uuid NOT NULL,
        product_variant_id uuid NOT NULL,
        supplier_sku varchar(64) NULL,
        purchase_price numeric(18,4) NOT NULL,
        currency char(3) NOT NULL,
        lead_time_days integer NOT NULL,
        min_order_quantity integer NOT NULL DEFAULT 1,
        is_preferred boolean NOT NULL DEFAULT false,
        status varchar(16) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_supplier_products_supplier_variant UNIQUE (supplier_id, product_variant_id),
        CONSTRAINT fk_supplier_products_supplier FOREIGN KEY (organization_id, supplier_id)
          REFERENCES suppliers (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_supplier_products_variant FOREIGN KEY (organization_id, product_variant_id)
          REFERENCES product_variants (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_supplier_products_price CHECK (purchase_price >= 0),
        CONSTRAINT ck_supplier_products_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_supplier_products_lead_time CHECK (lead_time_days BETWEEN 0 AND 3650),
        CONSTRAINT ck_supplier_products_moq CHECK (min_order_quantity >= 1),
        CONSTRAINT ck_supplier_products_status CHECK (status IN ('active', 'inactive'))
      )`);
    await q.query(`CREATE INDEX ix_supplier_products_variant ON supplier_products (product_variant_id)`);

    // --- Warehouses and storage locations -----------------------------------------
    await q.query(`
      CREATE TABLE warehouses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        code varchar(32) NOT NULL,
        name varchar(200) NOT NULL,
        address_line1 varchar(200) NULL,
        city varchar(120) NULL,
        postal_code varchar(20) NULL,
        country_code char(2) NULL,
        status varchar(16) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_warehouses_org_code UNIQUE (organization_id, code),
        CONSTRAINT uq_warehouses_org_id UNIQUE (organization_id, id),
        CONSTRAINT ck_warehouses_code CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
        CONSTRAINT ck_warehouses_status CHECK (status IN ('active', 'archived')),
        CONSTRAINT ck_warehouses_country CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$')
      )`);

    await q.query(`
      CREATE TABLE storage_locations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        parent_id uuid NULL,
        code varchar(32) NOT NULL,
        name varchar(120) NOT NULL,
        location_type varchar(16) NOT NULL DEFAULT 'bin',
        status varchar(16) NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_storage_locations_warehouse_code UNIQUE (warehouse_id, code),
        CONSTRAINT uq_storage_locations_org_id UNIQUE (organization_id, id),
        CONSTRAINT uq_storage_locations_warehouse_id UNIQUE (warehouse_id, id),
        CONSTRAINT fk_storage_locations_warehouse FOREIGN KEY (organization_id, warehouse_id)
          REFERENCES warehouses (organization_id, id) ON DELETE RESTRICT,
        -- A parent must be in the same warehouse.
        CONSTRAINT fk_storage_locations_parent FOREIGN KEY (warehouse_id, parent_id)
          REFERENCES storage_locations (warehouse_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_storage_locations_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id),
        CONSTRAINT ck_storage_locations_code CHECK (code ~ '^[A-Z0-9][A-Z0-9._/-]{0,31}$'),
        CONSTRAINT ck_storage_locations_type CHECK (location_type IN ('zone', 'aisle', 'rack', 'shelf', 'bin', 'area')),
        CONSTRAINT ck_storage_locations_status CHECK (status IN ('active', 'archived'))
      )`);
    await q.query(`CREATE INDEX ix_storage_locations_parent ON storage_locations (parent_id)`);

    // Reject circular parent chains (A -> B -> A) at the database level.
    await q.query(`
      CREATE FUNCTION scip_storage_location_no_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.parent_id IS NULL THEN
          RETURN NEW;
        END IF;
        IF EXISTS (
          WITH RECURSIVE ancestors(id, parent_id) AS (
            SELECT id, parent_id FROM storage_locations WHERE id = NEW.parent_id
            UNION
            SELECT l.id, l.parent_id FROM storage_locations l JOIN ancestors a ON l.id = a.parent_id
          )
          SELECT 1 FROM ancestors WHERE id = NEW.id
        ) THEN
          RAISE EXCEPTION 'Storage location hierarchy would become circular'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'ck_storage_locations_no_cycle';
        END IF;
        RETURN NEW;
      END;
      $$`);
    await q.query(`
      CREATE TRIGGER trg_storage_locations_no_cycle
        BEFORE INSERT OR UPDATE OF parent_id ON storage_locations
        FOR EACH ROW EXECUTE FUNCTION scip_storage_location_no_cycle()`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE storage_locations`);
    await q.query(`DROP FUNCTION scip_storage_location_no_cycle()`);
    await q.query(`DROP TABLE warehouses`);
    await q.query(`DROP TABLE supplier_products`);
    await q.query(`DROP TABLE supplier_contacts`);
    await q.query(`DROP TABLE suppliers`);
    await q.query(`DROP TABLE product_variants`);
    await q.query(`DROP TABLE products`);
    await q.query(`DROP TABLE product_categories`);
    await q.query(`DROP TABLE units_of_measure`);
  }
}
