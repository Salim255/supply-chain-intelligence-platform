import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 6: customers with addresses and draft sales orders.
 *
 * V0.1 sales orders are drafts only: they record demand and pricing but do not
 * reserve or decrease stock (reservation and fulfilment are future work).
 */
export class CustomersSales1700000000004 implements MigrationInterface {
  name = 'CustomersSales1700000000004';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE customers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        code varchar(32) NOT NULL,
        name varchar(200) NOT NULL,
        email varchar(254) NULL,
        phone varchar(40) NULL,
        tax_id varchar(40) NULL,
        currency char(3) NOT NULL,
        payment_terms_days integer NOT NULL DEFAULT 30,
        notes text NULL,
        status varchar(16) NOT NULL DEFAULT 'active',
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_customers_org_code UNIQUE (organization_id, code),
        CONSTRAINT uq_customers_org_id UNIQUE (organization_id, id),
        CONSTRAINT ck_customers_code CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
        CONSTRAINT ck_customers_name CHECK (length(trim(name)) > 0),
        CONSTRAINT ck_customers_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_customers_terms CHECK (payment_terms_days BETWEEN 0 AND 365),
        CONSTRAINT ck_customers_status CHECK (status IN ('active', 'on_hold', 'archived'))
      )`);
    await q.query(`CREATE INDEX ix_customers_org_name ON customers (organization_id, lower(name))`);

    await q.query(`
      CREATE TABLE customer_addresses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        customer_id uuid NOT NULL,
        address_type varchar(16) NOT NULL,
        label varchar(80) NULL,
        line1 varchar(200) NOT NULL,
        line2 varchar(200) NULL,
        postal_code varchar(20) NULL,
        city varchar(120) NOT NULL,
        country_code char(2) NOT NULL,
        is_default boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_customer_addresses_org_id UNIQUE (organization_id, id),
        CONSTRAINT fk_customer_addresses_customer FOREIGN KEY (organization_id, customer_id)
          REFERENCES customers (organization_id, id) ON DELETE CASCADE,
        CONSTRAINT ck_customer_addresses_type CHECK (address_type IN ('billing', 'shipping')),
        CONSTRAINT ck_customer_addresses_country CHECK (country_code ~ '^[A-Z]{2}$')
      )`);
    await q.query(`CREATE INDEX ix_customer_addresses_customer ON customer_addresses (customer_id)`);
    // At most one default address per customer and type.
    await q.query(`
      CREATE UNIQUE INDEX uq_customer_addresses_default
        ON customer_addresses (customer_id, address_type) WHERE is_default`);

    await q.query(`
      CREATE TABLE sales_orders (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        number varchar(32) NOT NULL,
        customer_id uuid NOT NULL,
        shipping_address_id uuid NULL,
        status varchar(16) NOT NULL DEFAULT 'draft',
        currency char(3) NOT NULL,
        order_date date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
        requested_date date NULL,
        customer_reference varchar(80) NULL,
        notes text NULL,
        total_amount numeric(18,4) NOT NULL DEFAULT 0,
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        cancelled_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_sales_orders_org_number UNIQUE (organization_id, number),
        CONSTRAINT uq_sales_orders_org_id UNIQUE (organization_id, id),
        CONSTRAINT fk_sales_orders_customer FOREIGN KEY (organization_id, customer_id)
          REFERENCES customers (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_sales_orders_shipping_address FOREIGN KEY (organization_id, shipping_address_id)
          REFERENCES customer_addresses (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_sales_orders_status CHECK (status IN ('draft', 'cancelled')),
        CONSTRAINT ck_sales_orders_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_sales_orders_total CHECK (total_amount >= 0),
        CONSTRAINT ck_sales_orders_requested CHECK (requested_date IS NULL OR requested_date >= order_date)
      )`);
    await q.query(`CREATE INDEX ix_sales_orders_org_status ON sales_orders (organization_id, status)`);
    await q.query(`CREATE INDEX ix_sales_orders_customer ON sales_orders (customer_id)`);

    await q.query(`
      CREATE TABLE sales_order_lines (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        sales_order_id uuid NOT NULL,
        line_no integer NOT NULL,
        product_variant_id uuid NOT NULL,
        quantity integer NOT NULL,
        unit_price numeric(18,4) NOT NULL,
        line_total numeric(18,4) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_so_lines_order_line_no UNIQUE (sales_order_id, line_no),
        CONSTRAINT uq_so_lines_order_variant UNIQUE (sales_order_id, product_variant_id),
        CONSTRAINT fk_so_lines_order FOREIGN KEY (organization_id, sales_order_id)
          REFERENCES sales_orders (organization_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_so_lines_variant FOREIGN KEY (organization_id, product_variant_id)
          REFERENCES product_variants (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_so_lines_quantity CHECK (quantity > 0),
        CONSTRAINT ck_so_lines_price CHECK (unit_price >= 0),
        CONSTRAINT ck_so_lines_total CHECK (line_total = round(unit_price * quantity, 4))
      )`);
    await q.query(`CREATE INDEX ix_so_lines_variant ON sales_order_lines (product_variant_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE sales_order_lines`);
    await q.query(`DROP TABLE sales_orders`);
    await q.query(`DROP TABLE customer_addresses`);
    await q.query(`DROP TABLE customers`);
  }
}
