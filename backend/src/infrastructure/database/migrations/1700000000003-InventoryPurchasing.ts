import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 5: inventory ledger, manual adjustments, purchase orders and goods receipts.
 *
 * - stock_movements is the immutable ledger; inventory_balances is its projection
 *   per (SKU, storage location), updated in the same transaction as each movement.
 * - Quantities are integers; money is NUMERIC(18,4) with an explicit currency.
 * - Idempotency: every stock-changing operation carries a client operation_id that
 *   is unique per organization.
 */
export class InventoryPurchasing1700000000003 implements MigrationInterface {
  name = 'InventoryPurchasing1700000000003';

  public async up(q: QueryRunner): Promise<void> {
    // --- Document numbering (PO-000001, GR-000001, ...) -------------------------
    await q.query(`
      CREATE TABLE document_sequences (
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        document_type varchar(32) NOT NULL,
        next_value bigint NOT NULL DEFAULT 1,
        PRIMARY KEY (organization_id, document_type),
        CONSTRAINT ck_document_sequences_next CHECK (next_value >= 1)
      )`);

    // --- Inventory balances (projection of the ledger) ------------------------------
    await q.query(`
      CREATE TABLE inventory_balances (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        product_variant_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        storage_location_id uuid NOT NULL,
        on_hand integer NOT NULL DEFAULT 0,
        reserved integer NOT NULL DEFAULT 0,
        blocked integer NOT NULL DEFAULT 0,
        version integer NOT NULL DEFAULT 0,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_inventory_balances_key UNIQUE (organization_id, product_variant_id, storage_location_id),
        CONSTRAINT fk_inventory_balances_variant FOREIGN KEY (organization_id, product_variant_id)
          REFERENCES product_variants (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_inventory_balances_warehouse FOREIGN KEY (organization_id, warehouse_id)
          REFERENCES warehouses (organization_id, id) ON DELETE RESTRICT,
        -- The location must belong to the stated warehouse.
        CONSTRAINT fk_inventory_balances_location FOREIGN KEY (warehouse_id, storage_location_id)
          REFERENCES storage_locations (warehouse_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_inventory_balances_on_hand_non_negative CHECK (on_hand >= 0),
        CONSTRAINT ck_inventory_balances_reserved_non_negative CHECK (reserved >= 0),
        CONSTRAINT ck_inventory_balances_blocked_non_negative CHECK (blocked >= 0),
        CONSTRAINT ck_inventory_balances_available_non_negative CHECK (on_hand - reserved - blocked >= 0)
      )`);
    await q.query(`CREATE INDEX ix_inventory_balances_warehouse ON inventory_balances (warehouse_id)`);
    await q.query(`CREATE INDEX ix_inventory_balances_location ON inventory_balances (storage_location_id)`);
    await q.query(`CREATE INDEX ix_inventory_balances_variant ON inventory_balances (product_variant_id)`);

    // --- Stock movements (immutable ledger) ------------------------------------------
    await q.query(`
      CREATE TABLE stock_movements (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        organization_id uuid NOT NULL,
        operation_id uuid NOT NULL,
        line_no integer NOT NULL,
        movement_type varchar(24) NOT NULL,
        product_variant_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        storage_location_id uuid NOT NULL,
        quantity integer NOT NULL,
        balance_after integer NOT NULL,
        reference_type varchar(32) NOT NULL,
        reference_id uuid NOT NULL,
        reason varchar(500) NULL,
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        occurred_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_stock_movements_operation_line UNIQUE (organization_id, operation_id, line_no),
        CONSTRAINT fk_stock_movements_variant FOREIGN KEY (organization_id, product_variant_id)
          REFERENCES product_variants (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_stock_movements_warehouse FOREIGN KEY (organization_id, warehouse_id)
          REFERENCES warehouses (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_stock_movements_location FOREIGN KEY (warehouse_id, storage_location_id)
          REFERENCES storage_locations (warehouse_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_stock_movements_quantity CHECK (quantity <> 0),
        CONSTRAINT ck_stock_movements_balance CHECK (balance_after >= 0),
        CONSTRAINT ck_stock_movements_type CHECK (
          movement_type IN ('receipt', 'opening_stock', 'adjustment_in', 'adjustment_out', 'issue')),
        CONSTRAINT ck_stock_movements_direction CHECK (
          (movement_type IN ('receipt', 'opening_stock', 'adjustment_in') AND quantity > 0) OR
          (movement_type IN ('adjustment_out', 'issue') AND quantity < 0))
      )`);
    await q.query(
      `CREATE INDEX ix_stock_movements_org_time ON stock_movements (organization_id, occurred_at DESC, id DESC)`,
    );
    await q.query(`CREATE INDEX ix_stock_movements_variant ON stock_movements (product_variant_id, id DESC)`);
    await q.query(`CREATE INDEX ix_stock_movements_location ON stock_movements (storage_location_id)`);
    await q.query(
      `CREATE INDEX ix_stock_movements_reference ON stock_movements (reference_type, reference_id)`,
    );
    await q.query(`
      CREATE TRIGGER trg_stock_movements_immutable
        BEFORE UPDATE OR DELETE ON stock_movements
        FOR EACH ROW EXECUTE FUNCTION scip_forbid_mutation()`);

    // --- Manual inventory adjustments -------------------------------------------------
    await q.query(`
      CREATE TABLE inventory_adjustments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        operation_id uuid NOT NULL,
        request_hash char(64) NOT NULL,
        kind varchar(16) NOT NULL,
        product_variant_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        storage_location_id uuid NOT NULL,
        quantity integer NOT NULL,
        reason varchar(500) NULL,
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_inventory_adjustments_operation UNIQUE (organization_id, operation_id),
        CONSTRAINT fk_inventory_adjustments_variant FOREIGN KEY (organization_id, product_variant_id)
          REFERENCES product_variants (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_inventory_adjustments_location FOREIGN KEY (warehouse_id, storage_location_id)
          REFERENCES storage_locations (warehouse_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_inventory_adjustments_kind CHECK (kind IN ('opening_stock', 'adjustment', 'issue')),
        CONSTRAINT ck_inventory_adjustments_quantity CHECK (quantity <> 0),
        CONSTRAINT ck_inventory_adjustments_reason CHECK (
          kind <> 'adjustment' OR (reason IS NOT NULL AND length(trim(reason)) > 0))
      )`);
    await q.query(`
      CREATE TRIGGER trg_inventory_adjustments_immutable
        BEFORE UPDATE OR DELETE ON inventory_adjustments
        FOR EACH ROW EXECUTE FUNCTION scip_forbid_mutation()`);

    // --- Purchase orders ------------------------------------------------------------------
    await q.query(`
      CREATE TABLE purchase_orders (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
        number varchar(32) NOT NULL,
        supplier_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'draft',
        currency char(3) NOT NULL,
        order_date date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
        expected_date date NULL,
        notes text NULL,
        total_amount numeric(18,4) NOT NULL DEFAULT 0,
        created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        confirmed_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        confirmed_at timestamptz NULL,
        cancelled_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_purchase_orders_org_number UNIQUE (organization_id, number),
        CONSTRAINT uq_purchase_orders_org_id UNIQUE (organization_id, id),
        CONSTRAINT fk_purchase_orders_supplier FOREIGN KEY (organization_id, supplier_id)
          REFERENCES suppliers (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_purchase_orders_warehouse FOREIGN KEY (organization_id, warehouse_id)
          REFERENCES warehouses (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_purchase_orders_status CHECK (
          status IN ('draft', 'confirmed', 'partially_received', 'received', 'cancelled')),
        CONSTRAINT ck_purchase_orders_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_purchase_orders_total CHECK (total_amount >= 0),
        CONSTRAINT ck_purchase_orders_expected CHECK (expected_date IS NULL OR expected_date >= order_date)
      )`);
    await q.query(`CREATE INDEX ix_purchase_orders_org_status ON purchase_orders (organization_id, status)`);
    await q.query(`CREATE INDEX ix_purchase_orders_supplier ON purchase_orders (supplier_id)`);

    await q.query(`
      CREATE TABLE purchase_order_lines (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        purchase_order_id uuid NOT NULL,
        line_no integer NOT NULL,
        product_variant_id uuid NOT NULL,
        quantity_ordered integer NOT NULL,
        quantity_received integer NOT NULL DEFAULT 0,
        unit_price numeric(18,4) NOT NULL,
        line_total numeric(18,4) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_po_lines_order_line_no UNIQUE (purchase_order_id, line_no),
        CONSTRAINT uq_po_lines_order_variant UNIQUE (purchase_order_id, product_variant_id),
        CONSTRAINT uq_po_lines_org_id UNIQUE (organization_id, id),
        CONSTRAINT fk_po_lines_order FOREIGN KEY (organization_id, purchase_order_id)
          REFERENCES purchase_orders (organization_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_po_lines_variant FOREIGN KEY (organization_id, product_variant_id)
          REFERENCES product_variants (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_po_lines_quantity_positive CHECK (quantity_ordered > 0),
        CONSTRAINT ck_po_lines_received_non_negative CHECK (quantity_received >= 0),
        CONSTRAINT ck_po_lines_received_le_ordered CHECK (quantity_received <= quantity_ordered),
        CONSTRAINT ck_po_lines_price CHECK (unit_price >= 0),
        CONSTRAINT ck_po_lines_total CHECK (line_total = round(unit_price * quantity_ordered, 4))
      )`);
    await q.query(`CREATE INDEX ix_po_lines_variant ON purchase_order_lines (product_variant_id)`);

    // --- Goods receipts ---------------------------------------------------------------------
    await q.query(`
      CREATE TABLE goods_receipts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        number varchar(32) NOT NULL,
        operation_id uuid NOT NULL,
        request_hash char(64) NOT NULL,
        purchase_order_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        received_at timestamptz NOT NULL DEFAULT now(),
        notes text NULL,
        total_amount numeric(18,4) NOT NULL,
        currency char(3) NOT NULL,
        received_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_goods_receipts_org_number UNIQUE (organization_id, number),
        CONSTRAINT uq_goods_receipts_operation UNIQUE (organization_id, operation_id),
        CONSTRAINT uq_goods_receipts_org_id UNIQUE (organization_id, id),
        CONSTRAINT fk_goods_receipts_order FOREIGN KEY (organization_id, purchase_order_id)
          REFERENCES purchase_orders (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_goods_receipts_warehouse FOREIGN KEY (organization_id, warehouse_id)
          REFERENCES warehouses (organization_id, id) ON DELETE RESTRICT
      )`);
    await q.query(`CREATE INDEX ix_goods_receipts_order ON goods_receipts (purchase_order_id)`);

    await q.query(`
      CREATE TABLE goods_receipt_lines (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        goods_receipt_id uuid NOT NULL,
        purchase_order_line_id uuid NOT NULL,
        product_variant_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        storage_location_id uuid NOT NULL,
        quantity integer NOT NULL,
        unit_price numeric(18,4) NOT NULL,
        line_total numeric(18,4) NOT NULL,
        CONSTRAINT uq_goods_receipt_lines_po_line UNIQUE (goods_receipt_id, purchase_order_line_id),
        CONSTRAINT fk_goods_receipt_lines_receipt FOREIGN KEY (organization_id, goods_receipt_id)
          REFERENCES goods_receipts (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_goods_receipt_lines_po_line FOREIGN KEY (organization_id, purchase_order_line_id)
          REFERENCES purchase_order_lines (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_goods_receipt_lines_variant FOREIGN KEY (organization_id, product_variant_id)
          REFERENCES product_variants (organization_id, id) ON DELETE RESTRICT,
        CONSTRAINT fk_goods_receipt_lines_location FOREIGN KEY (warehouse_id, storage_location_id)
          REFERENCES storage_locations (warehouse_id, id) ON DELETE RESTRICT,
        CONSTRAINT ck_goods_receipt_lines_quantity CHECK (quantity > 0),
        CONSTRAINT ck_goods_receipt_lines_total CHECK (line_total = round(unit_price * quantity, 4))
      )`);
    for (const table of ['goods_receipts', 'goods_receipt_lines']) {
      await q.query(`
        CREATE TRIGGER trg_${table}_immutable
          BEFORE UPDATE OR DELETE ON ${table}
          FOR EACH ROW EXECUTE FUNCTION scip_forbid_mutation()`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE goods_receipt_lines`);
    await q.query(`DROP TABLE goods_receipts`);
    await q.query(`DROP TABLE purchase_order_lines`);
    await q.query(`DROP TABLE purchase_orders`);
    await q.query(`DROP TABLE inventory_adjustments`);
    await q.query(`DROP TABLE stock_movements`);
    await q.query(`DROP TABLE inventory_balances`);
    await q.query(`DROP TABLE document_sequences`);
  }
}
