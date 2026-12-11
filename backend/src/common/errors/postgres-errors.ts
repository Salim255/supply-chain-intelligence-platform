import { QueryFailedError } from 'typeorm';
import { BusinessRuleError, ConflictError, DomainError } from './domain-errors';

interface PgDriverError {
  code?: string;
  constraint?: string;
}

/**
 * Friendly messages for named database constraints. Constraint names are
 * defined in the migrations; database constraints are the last line of
 * defence behind application-level validation.
 */
const CONSTRAINT_MESSAGES: Record<string, string> = {
  uq_users_email: 'A user with this email already exists',
  uq_organizations_code: 'An organization with this code already exists',
  uq_product_variants_org_sku: 'A SKU with this code already exists in this organization',
  uq_product_categories_org_name: 'A category with this name already exists',
  uq_units_of_measure_org_code: 'A unit of measure with this code already exists',
  uq_suppliers_org_code: 'A supplier with this code already exists',
  uq_supplier_products_supplier_variant: 'This supplier already offers this SKU',
  uq_warehouses_org_code: 'A warehouse with this code already exists',
  uq_storage_locations_warehouse_code: 'A location with this code already exists in this warehouse',
  uq_customers_org_code: 'A customer with this code already exists',
  uq_organization_members_org_user: 'This user is already a member of the organization',
  ck_inventory_balances_on_hand_non_negative: 'Physical inventory cannot become negative',
  ck_inventory_balances_available_non_negative: 'Inventory cannot drop below reserved and blocked quantities',
  ck_po_lines_received_le_ordered: 'Received quantity cannot exceed ordered quantity',
  uq_so_lines_order_variant: 'This SKU is already on the sales order; change the existing line instead',
  uq_customer_addresses_default: 'The customer already has a default address of this type',
  uq_po_lines_order_variant: 'This SKU is already on the purchase order; change the existing line instead',
  uq_inventory_adjustments_operation: 'This operation was already submitted',
  uq_goods_receipts_operation: 'This receipt was already submitted',
  ck_stock_movements_balance: 'Physical inventory cannot become negative',
};

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const driver = (error instanceof QueryFailedError ? error.driverError : undefined) as
    PgDriverError | undefined;
  return driver?.code === '23505' && (!constraint || driver.constraint === constraint);
}

/** Translate PostgreSQL integrity errors into domain errors; returns undefined for anything else. */
export function translatePostgresError(error: unknown): DomainError | undefined {
  if (!(error instanceof QueryFailedError)) return undefined;
  const driver = error.driverError as PgDriverError;
  const constraint = driver.constraint;
  const friendly = constraint ? CONSTRAINT_MESSAGES[constraint] : undefined;
  switch (driver.code) {
    case '23505':
      return new ConflictError(friendly ?? 'The record conflicts with an existing record', { constraint });
    case '23503':
      return new ConflictError(friendly ?? 'The record is referenced by, or references, another record', {
        constraint,
      });
    case '23514':
      return new BusinessRuleError(friendly ?? 'The operation violates a business rule', { constraint });
    case '40001':
    case '40P01':
      return new ConflictError('The record was modified concurrently; please retry');
    default:
      return undefined;
  }
}
