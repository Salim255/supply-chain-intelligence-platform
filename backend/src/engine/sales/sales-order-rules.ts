import { RuleViolation } from '../shared/rule-violation';

/**
 * V0.1 sales orders are drafts: they capture demand and prices but never
 * reserve or move stock. Confirmation, reservation and fulfilment are future
 * engine work (see docs/future-engine-boundaries.md).
 */
export type SalesOrderStatus = 'draft' | 'cancelled';

export function assertSalesDraft(status: SalesOrderStatus): void {
  if (status !== 'draft') {
    throw new RuleViolation('not_draft', 'Only draft sales orders can be changed');
  }
}

/** Customers on hold or archived cannot receive new orders. */
export function assertCustomerCanOrder(customer: { code: string; status: string }): void {
  if (customer.status === 'archived') {
    throw new RuleViolation('customer_archived', `Customer ${customer.code} is archived`);
  }
  if (customer.status === 'on_hold') {
    throw new RuleViolation('customer_on_hold', `Customer ${customer.code} is on hold`);
  }
}

/**
 * Informational availability check for a draft line: how much of the requested
 * quantity the currently available stock would cover. Does not reserve anything.
 */
export function availabilityFor(
  requested: number,
  available: number,
): {
  status: 'available' | 'partial' | 'unavailable';
  shortBy: number;
} {
  if (available >= requested) return { status: 'available', shortBy: 0 };
  if (available > 0) return { status: 'partial', shortBy: requested - available };
  return { status: 'unavailable', shortBy: requested };
}
