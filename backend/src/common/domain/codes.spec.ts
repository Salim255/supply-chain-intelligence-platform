import { normalizeCode, normalizeCurrency, normalizeSku } from './codes';

describe('business code normalisation', () => {
  it('upper-cases and trims codes', () => {
    expect(normalizeCode(' wh-main ')).toBe('WH-MAIN');
    expect(normalizeSku('lap-16gb/blk')).toBe('LAP-16GB/BLK');
  });

  it('rejects invalid codes', () => {
    expect(() => normalizeCode('has space')).toThrow(/invalid/);
    expect(() => normalizeSku('')).toThrow(/invalid/);
    expect(() => normalizeSku('-LEADING')).toThrow(/invalid/);
  });

  it('validates currency codes', () => {
    expect(normalizeCurrency('eur')).toBe('EUR');
    expect(() => normalizeCurrency('EURO')).toThrow();
  });
});
