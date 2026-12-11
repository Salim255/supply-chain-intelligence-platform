import { RuleViolation } from '../shared/rule-violation';
import { applyStockChange, availableQuantity, classifyAdjustment, reconcile } from './stock-rules';

const ruleOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleViolation) return e.rule;
    throw e;
  }
  return undefined;
};

describe('stock rules', () => {
  const empty = { onHand: 0, reserved: 0, blocked: 0 };

  it('adds and removes whole units', () => {
    expect(applyStockChange(empty, 60)).toEqual({ onHand: 60, reserved: 0, blocked: 0 });
    expect(applyStockChange({ onHand: 60, reserved: 0, blocked: 0 }, -60).onHand).toBe(0);
  });

  it('never allows negative physical stock', () => {
    expect(ruleOf(() => applyStockChange({ onHand: 5, reserved: 0, blocked: 0 }, -6))).toBe('negative_stock');
  });

  it('never drops below reserved + blocked units', () => {
    const p = { onHand: 10, reserved: 4, blocked: 2 };
    expect(availableQuantity(p)).toBe(4);
    expect(applyStockChange(p, -4).onHand).toBe(6);
    expect(ruleOf(() => applyStockChange(p, -5))).toBe('below_committed');
  });

  it('rejects zero and fractional quantities', () => {
    expect(ruleOf(() => applyStockChange(empty, 0))).toBe('zero_quantity');
    expect(ruleOf(() => applyStockChange(empty, 1.5))).toBe('integer_quantity');
  });

  it('classifies adjustments and enforces their direction and reason', () => {
    expect(classifyAdjustment('opening_stock', 10, null)).toBe('opening_stock');
    expect(classifyAdjustment('adjustment', 3, 'Cycle count')).toBe('adjustment_in');
    expect(classifyAdjustment('adjustment', -3, 'Damaged')).toBe('adjustment_out');
    expect(classifyAdjustment('issue', -2, null)).toBe('issue');
    expect(ruleOf(() => classifyAdjustment('opening_stock', -1, null))).toBe('opening_stock_positive');
    expect(ruleOf(() => classifyAdjustment('issue', 1, null))).toBe('issue_negative');
    expect(ruleOf(() => classifyAdjustment('adjustment', -1, '  '))).toBe('reason_required');
  });

  it('reports balances that disagree with the movement ledger', () => {
    expect(
      reconcile([
        { key: 'ok', onHand: 100, movementTotal: 100, lastBalanceAfter: 100 },
        { key: 'drift', onHand: 90, movementTotal: 100, lastBalanceAfter: 100 },
        { key: 'running', onHand: 100, movementTotal: 100, lastBalanceAfter: 60 },
      ]).map((i) => [i.key, i.problem]),
    ).toEqual([
      ['drift', 'ledger_mismatch'],
      ['running', 'running_balance_mismatch'],
    ]);
  });
});
