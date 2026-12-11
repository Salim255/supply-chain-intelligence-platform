import Decimal from 'decimal.js';
import { assertInteger, RuleViolation } from '../shared/rule-violation';

export type PurchaseOrderStatus = 'draft' | 'confirmed' | 'partially_received' | 'received' | 'cancelled';

const MONEY_SCALE = 4;
const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

/** quantity × unit price with exact decimal arithmetic (string in, string out). */
export function orderLineTotal(quantity: number, unitPrice: string): string {
  assertInteger(quantity, 'Quantity');
  return new D(unitPrice).times(quantity).toFixed(MONEY_SCALE);
}

export function orderTotal(lineTotals: string[]): string {
  return lineTotals.reduce((acc, v) => acc.plus(v), new D(0)).toFixed(MONEY_SCALE);
}

export interface OrderLineState {
  id: string;
  lineNo: number;
  quantityOrdered: number;
  quantityReceived: number;
}

export function remainingQuantity(line: OrderLineState): number {
  return line.quantityOrdered - line.quantityReceived;
}

export interface ReceiptRequestLine {
  purchaseOrderLineId: string;
  quantity: number;
}

export interface PlannedReceiptLine {
  line: OrderLineState;
  quantity: number;
  receivedAfter: number;
}

export interface ReceiptPlan {
  lines: PlannedReceiptLine[];
  statusAfter: 'partially_received' | 'received';
}

/** Statuses in which goods may be received. */
export function canReceive(status: PurchaseOrderStatus): boolean {
  return status === 'confirmed' || status === 'partially_received';
}

/** Status of a confirmed order derived from its received quantities. */
export function receivingStatus(lines: OrderLineState[]): 'confirmed' | 'partially_received' | 'received' {
  const received = lines.reduce((n, l) => n + l.quantityReceived, 0);
  if (received === 0) return 'confirmed';
  return lines.every((l) => l.quantityReceived >= l.quantityOrdered) ? 'received' : 'partially_received';
}

/**
 * Validate a goods receipt against the order and compute the result.
 * Each order line may appear once; quantities must be positive whole numbers
 * and must not exceed what remains to be received.
 */
export function planReceipt(
  status: PurchaseOrderStatus,
  orderLines: OrderLineState[],
  request: ReceiptRequestLine[],
): ReceiptPlan {
  if (!canReceive(status)) {
    throw new RuleViolation(
      'order_not_receivable',
      `Goods cannot be received for a ${status.replace('_', ' ')} purchase order`,
      {
        status,
      },
    );
  }
  if (request.length === 0) throw new RuleViolation('empty_receipt', 'A receipt needs at least one line');

  const byId = new Map(orderLines.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const planned: PlannedReceiptLine[] = [];
  for (const r of request) {
    const line = byId.get(r.purchaseOrderLineId);
    if (!line) {
      throw new RuleViolation(
        'unknown_line',
        'The receipt references a line that is not on this purchase order',
        {
          purchaseOrderLineId: r.purchaseOrderLineId,
        },
      );
    }
    if (seen.has(line.id)) {
      throw new RuleViolation(
        'duplicate_line',
        `Order line ${line.lineNo} appears more than once in the receipt`,
      );
    }
    seen.add(line.id);
    assertInteger(r.quantity, 'Received quantity');
    if (r.quantity <= 0) throw new RuleViolation('positive_quantity', 'Received quantities must be positive');
    const remaining = remainingQuantity(line);
    if (r.quantity > remaining) {
      throw new RuleViolation(
        'over_receipt',
        `Line ${line.lineNo}: cannot receive ${r.quantity}, only ${remaining} remaining`,
        { lineNo: line.lineNo, remaining, requested: r.quantity },
      );
    }
    planned.push({ line, quantity: r.quantity, receivedAfter: line.quantityReceived + r.quantity });
  }

  const after = orderLines.map((l) => {
    const p = planned.find((x) => x.line.id === l.id);
    return p ? { ...l, quantityReceived: p.receivedAfter } : l;
  });
  const statusAfter = receivingStatus(after);
  return { lines: planned, statusAfter: statusAfter === 'received' ? 'received' : 'partially_received' };
}

/** Allowed manual status transitions (receiving transitions are derived by planReceipt). */
export function assertTransition(
  from: PurchaseOrderStatus,
  to: 'confirmed' | 'cancelled',
  receivedUnits: number,
): void {
  if (to === 'confirmed' && from !== 'draft') {
    throw new RuleViolation(
      'invalid_transition',
      `Only draft purchase orders can be confirmed (order is ${from})`,
    );
  }
  if (to === 'cancelled') {
    if ((from !== 'draft' && from !== 'confirmed') || receivedUnits > 0) {
      throw new RuleViolation(
        'invalid_transition',
        `A ${from.replace('_', ' ')} purchase order cannot be cancelled`,
      );
    }
  }
}

export function assertDraft(status: PurchaseOrderStatus): void {
  if (status !== 'draft') {
    throw new RuleViolation('not_draft', 'Only draft purchase orders can be edited');
  }
}
