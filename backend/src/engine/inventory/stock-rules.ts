import { assertInteger, RuleViolation } from '../shared/rule-violation';

/** Quantities of one SKU at one storage location. All values are whole units. */
export interface StockPosition {
  onHand: number;
  reserved: number;
  blocked: number;
}

export type MovementType = 'receipt' | 'opening_stock' | 'adjustment_in' | 'adjustment_out' | 'issue';
export type AdjustmentKind = 'opening_stock' | 'adjustment' | 'issue';

/** Units that can be committed to new demand: on hand minus reserved and blocked. */
export function availableQuantity(p: StockPosition): number {
  return p.onHand - p.reserved - p.blocked;
}

/**
 * Apply a signed quantity change to a stock position.
 * Physical stock can never become negative and never drop below the units
 * already reserved or blocked.
 */
export function applyStockChange(position: StockPosition, delta: number): StockPosition {
  assertInteger(delta, 'Quantity');
  if (delta === 0) throw new RuleViolation('zero_quantity', 'Quantity must not be zero');
  const onHand = position.onHand + delta;
  if (onHand < 0) {
    throw new RuleViolation(
      'negative_stock',
      `Insufficient stock: ${position.onHand} on hand, change of ${delta} requested`,
      { onHand: position.onHand, requested: delta },
    );
  }
  if (onHand < position.reserved + position.blocked) {
    throw new RuleViolation(
      'below_committed',
      `Insufficient available stock: ${availableQuantity(position)} available, change of ${delta} requested`,
      { available: availableQuantity(position), requested: delta },
    );
  }
  return { ...position, onHand };
}

/**
 * Validate a manual inventory adjustment and derive its movement type.
 * Opening stock only adds, issues only remove, corrections go either way and
 * must state a reason.
 */
export function classifyAdjustment(kind: AdjustmentKind, delta: number, reason: string | null): MovementType {
  assertInteger(delta, 'Quantity');
  if (delta === 0) throw new RuleViolation('zero_quantity', 'Quantity must not be zero');
  switch (kind) {
    case 'opening_stock':
      if (delta < 0)
        throw new RuleViolation('opening_stock_positive', 'Opening stock must be a positive quantity');
      return 'opening_stock';
    case 'issue':
      if (delta > 0)
        throw new RuleViolation('issue_negative', 'An issue removes stock: the quantity must be negative');
      return 'issue';
    case 'adjustment':
      if (!reason || !reason.trim()) {
        throw new RuleViolation('reason_required', 'A reason is required for inventory adjustments');
      }
      return delta > 0 ? 'adjustment_in' : 'adjustment_out';
  }
}

export interface ReconciliationInput {
  key: string;
  onHand: number;
  movementTotal: number;
  lastBalanceAfter: number | null;
}

export interface ReconciliationIssue {
  key: string;
  onHand: number;
  movementTotal: number;
  lastBalanceAfter: number | null;
  problem: 'ledger_mismatch' | 'running_balance_mismatch';
}

/**
 * The balance table is a projection of the movement ledger: for every SKU and
 * location, on-hand must equal the sum of all movements and the running
 * balance recorded on the latest movement.
 */
export function reconcile(rows: ReconciliationInput[]): ReconciliationIssue[] {
  const issues: ReconciliationIssue[] = [];
  for (const r of rows) {
    if (r.onHand !== r.movementTotal) {
      issues.push({ ...r, problem: 'ledger_mismatch' });
    } else if ((r.lastBalanceAfter ?? 0) !== r.onHand) {
      issues.push({ ...r, problem: 'running_balance_mismatch' });
    }
  }
  return issues;
}
