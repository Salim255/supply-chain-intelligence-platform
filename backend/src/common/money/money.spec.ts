import { lineTotal, MONEY_PATTERN, normalizeMoney, sumMoney } from './money';

describe('money (exact decimal arithmetic)', () => {
  it('computes 100 × 50 = 5000 exactly', () => {
    expect(lineTotal(100, '50')).toBe('5000.0000');
  });

  it('avoids binary floating point errors', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumMoney(['0.1', '0.2'])).toBe('0.3000');
    expect(lineTotal(3, '0.1')).toBe('0.3000');
  });

  it('handles large values without precision loss', () => {
    expect(lineTotal(1_000_000, '99999999.9999')).toBe('99999999999900.0000');
  });

  it('rejects fractional quantities', () => {
    expect(() => lineTotal(1.5, '10')).toThrow(/integer/);
  });

  it('normalises to four decimal places', () => {
    expect(normalizeMoney('12.5')).toBe('12.5000');
  });

  it('validates money strings', () => {
    expect(MONEY_PATTERN.test('50')).toBe(true);
    expect(MONEY_PATTERN.test('50.1234')).toBe(true);
    expect(MONEY_PATTERN.test('50.12345')).toBe(false);
    expect(MONEY_PATTERN.test('-1')).toBe(false);
    expect(MONEY_PATTERN.test('1e3')).toBe(false);
  });
});
