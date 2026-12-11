import { RuleViolation } from '../shared/rule-violation';
import { lineAmount, sumAmounts } from '../shared/money';
import { assertCustomerCanOrder, assertSalesDraft, availabilityFor } from './sales-order-rules';

describe('sales order rules', () => {
  it('only drafts can be changed', () => {
    expect(() => assertSalesDraft('draft')).not.toThrow();
    expect(() => assertSalesDraft('cancelled')).toThrow(RuleViolation);
  });

  it('blocks customers on hold or archived', () => {
    expect(() => assertCustomerCanOrder({ code: 'C1', status: 'active' })).not.toThrow();
    expect(() => assertCustomerCanOrder({ code: 'C1', status: 'on_hold' })).toThrow(/on hold/);
    expect(() => assertCustomerCanOrder({ code: 'C1', status: 'archived' })).toThrow(/archived/);
  });

  it('reports availability without reserving', () => {
    expect(availabilityFor(10, 25)).toEqual({ status: 'available', shortBy: 0 });
    expect(availabilityFor(10, 4)).toEqual({ status: 'partial', shortBy: 6 });
    expect(availabilityFor(10, 0)).toEqual({ status: 'unavailable', shortBy: 10 });
  });

  it('computes exact amounts', () => {
    expect(lineAmount(3, '19.99')).toBe('59.9700');
    expect(sumAmounts(['0.1', '0.2'])).toBe('0.3000');
  });
});
