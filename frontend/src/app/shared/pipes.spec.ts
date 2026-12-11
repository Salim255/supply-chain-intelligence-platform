import { formatDecimal, MoneyPipe, SignedQuantityPipe, JoinPipe } from './pipes';

describe('money formatting', () => {
  it('formats exact API decimals without floating point', () => {
    expect(new MoneyPipe().transform('5000.0000', 'EUR')).toBe('EUR 5,000.00');
    expect(formatDecimal('0.3000')).toBe('0.30');
    expect(formatDecimal('1234567890123.4567')).toBe('1,234,567,890,123.46');
  });

  it('rounds half up', () => {
    expect(formatDecimal('4999.995')).toBe('5,000.00');
    expect(formatDecimal('0.004')).toBe('0.00');
    expect(formatDecimal('-2.345')).toBe('-2.35');
  });

  it('formats signed movement quantities', () => {
    const pipe = new SignedQuantityPipe();
    expect(pipe.transform(60)).toBe('+60');
    expect(pipe.transform(-5)).toBe('−5');
  });

  it('joins only non-empty parts', () => {
    const pipe = new JoinPipe();
    expect(pipe.transform(['Rotterdam', null, 'NL'])).toBe('Rotterdam, NL');
    expect(pipe.transform([null, '  ', undefined])).toBe('—');
    expect(pipe.transform(['3011', 'Rotterdam'], ' ')).toBe('3011 Rotterdam');
  });
});
