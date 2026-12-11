import Decimal from 'decimal.js';
import { assertInteger } from './rule-violation';

/** Monetary amounts are decimal strings with 4 fraction digits (NUMERIC(18,4)). */
export const MONEY_SCALE = 4;

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

/** quantity × unit price with exact decimal arithmetic (string in, string out). */
export function lineAmount(quantity: number, unitPrice: string): string {
  assertInteger(quantity, 'Quantity');
  return new D(unitPrice).times(quantity).toFixed(MONEY_SCALE);
}

/** Exact sum of decimal amounts. */
export function sumAmounts(amounts: string[]): string {
  return amounts.reduce((acc, v) => acc.plus(v), new D(0)).toFixed(MONEY_SCALE);
}
