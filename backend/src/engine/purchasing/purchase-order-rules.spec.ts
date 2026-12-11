import { RuleViolation } from '../shared/rule-violation';
import {
  assertTransition,
  orderLineTotal,
  orderTotal,
  planReceipt,
  receivingStatus,
  remainingQuantity,
} from './purchase-order-rules';

const ruleOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleViolation) return e.rule;
    throw e;
  }
  return undefined;
};

describe('purchase order rules', () => {
  const line = { id: 'l1', lineNo: 1, quantityOrdered: 100, quantityReceived: 0 };

  it('computes exact decimal totals', () => {
    expect(orderLineTotal(100, '50')).toBe('5000.0000');
    expect(orderLineTotal(3, '0.1')).toBe('0.3000');
    expect(orderLineTotal(7, '19.99')).toBe('139.9300');
    expect(orderTotal(['0.1000', '0.2000'])).toBe('0.3000');
    expect(orderTotal([])).toBe('0.0000');
  });

  it('plans a partial and then a completing receipt (100 = 60 + 40)', () => {
    const first = planReceipt('confirmed', [line], [{ purchaseOrderLineId: 'l1', quantity: 60 }]);
    expect(first.statusAfter).toBe('partially_received');
    expect(first.lines[0].receivedAfter).toBe(60);

    const afterFirst = { ...line, quantityReceived: 60 };
    expect(remainingQuantity(afterFirst)).toBe(40);
    const second = planReceipt(
      'partially_received',
      [afterFirst],
      [{ purchaseOrderLineId: 'l1', quantity: 40 }],
    );
    expect(second.statusAfter).toBe('received');
  });

  it('rejects over-receipt, duplicates, unknown lines and non-positive quantities', () => {
    const afterFirst = { ...line, quantityReceived: 60 };
    expect(
      ruleOf(() =>
        planReceipt('partially_received', [afterFirst], [{ purchaseOrderLineId: 'l1', quantity: 41 }]),
      ),
    ).toBe('over_receipt');
    expect(
      ruleOf(() =>
        planReceipt(
          'confirmed',
          [line],
          [
            { purchaseOrderLineId: 'l1', quantity: 1 },
            { purchaseOrderLineId: 'l1', quantity: 1 },
          ],
        ),
      ),
    ).toBe('duplicate_line');
    expect(ruleOf(() => planReceipt('confirmed', [line], [{ purchaseOrderLineId: 'zz', quantity: 1 }]))).toBe(
      'unknown_line',
    );
    expect(ruleOf(() => planReceipt('confirmed', [line], [{ purchaseOrderLineId: 'l1', quantity: 0 }]))).toBe(
      'positive_quantity',
    );
    expect(ruleOf(() => planReceipt('confirmed', [line], []))).toBe('empty_receipt');
  });

  it('only receives confirmed or partially received orders', () => {
    for (const status of ['draft', 'received', 'cancelled'] as const) {
      expect(ruleOf(() => planReceipt(status, [line], [{ purchaseOrderLineId: 'l1', quantity: 1 }]))).toBe(
        'order_not_receivable',
      );
    }
  });

  it('derives the receiving status from all lines', () => {
    const l2 = { id: 'l2', lineNo: 2, quantityOrdered: 5, quantityReceived: 0 };
    expect(receivingStatus([line, l2])).toBe('confirmed');
    expect(receivingStatus([{ ...line, quantityReceived: 100 }, l2])).toBe('partially_received');
    expect(
      receivingStatus([
        { ...line, quantityReceived: 100 },
        { ...l2, quantityReceived: 5 },
      ]),
    ).toBe('received');
  });

  it('allows confirm only from draft, cancel only before anything is received', () => {
    expect(() => assertTransition('draft', 'confirmed', 0)).not.toThrow();
    expect(ruleOf(() => assertTransition('confirmed', 'confirmed', 0))).toBe('invalid_transition');
    expect(() => assertTransition('draft', 'cancelled', 0)).not.toThrow();
    expect(() => assertTransition('confirmed', 'cancelled', 0)).not.toThrow();
    expect(ruleOf(() => assertTransition('partially_received', 'cancelled', 60))).toBe('invalid_transition');
    expect(ruleOf(() => assertTransition('cancelled', 'cancelled', 0))).toBe('invalid_transition');
  });
});
