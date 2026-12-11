import Decimal from 'decimal.js';

/**
 * Exact decimal arithmetic for monetary values. Amounts travel through the
 * system as strings (PostgreSQL NUMERIC -> string) and are only converted to
 * Decimal for calculation; JavaScript numbers are never used for money.
 */
export const MONEY_SCALE = 4;

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type MoneyInput = string | number | Decimal;

export function money(value: MoneyInput): Decimal {
  return new D(value);
}

/** quantity × unit price, exact, rounded to the storage scale. */
export function lineTotal(quantity: number, unitPrice: MoneyInput): string {
  if (!Number.isInteger(quantity)) throw new Error('Quantities must be integers');
  return money(unitPrice).times(quantity).toFixed(MONEY_SCALE);
}

export function sumMoney(values: MoneyInput[]): string {
  return values.reduce<Decimal>((acc, v) => acc.plus(money(v)), money(0)).toFixed(MONEY_SCALE);
}

export function normalizeMoney(value: MoneyInput): string {
  return money(value).toFixed(MONEY_SCALE);
}

/** Valid non-negative decimal string with at most MONEY_SCALE fraction digits. */
export const MONEY_PATTERN = /^\d{1,14}(\.\d{1,4})?$/;
