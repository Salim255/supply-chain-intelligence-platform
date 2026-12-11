import { ValidationError } from '../errors/domain-errors';

/**
 * Business codes (warehouse, supplier, customer, location codes and SKUs) are
 * stored upper-case so uniqueness is case-insensitive at the database level.
 */
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,31}$/;
const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._/-]{0,63}$/;
const LOCATION_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._/-]{0,31}$/;

function normalize(value: string, pattern: RegExp, what: string, rule: string): string {
  const code = value.trim().toUpperCase();
  if (!pattern.test(code)) throw new ValidationError(`${what} "${value}" is invalid: ${rule}`);
  return code;
}

export const normalizeCode = (value: string, what = 'Code') =>
  normalize(value, CODE_PATTERN, what, 'use 1–32 characters A–Z, 0–9, "-" or "_"');

export const normalizeSku = (value: string) =>
  normalize(value, SKU_PATTERN, 'SKU', 'use 1–64 characters A–Z, 0–9, ".", "_", "/" or "-"');

export const normalizeLocationCode = (value: string) =>
  normalize(
    value,
    LOCATION_CODE_PATTERN,
    'Location code',
    'use 1–32 characters A–Z, 0–9, ".", "_", "/" or "-"',
  );

export function normalizeCurrency(value: string): string {
  const c = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c))
    throw new ValidationError(`Currency "${value}" must be an ISO 4217 code such as EUR`);
  return c;
}

export function normalizeCountry(value: string | null | undefined): string | null {
  if (!value) return null;
  const c = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) throw new ValidationError(`Country "${value}" must be an ISO 3166 alpha-2 code`);
  return c;
}

/** Trim optional text; empty strings become null. */
export function optionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const t = value.trim();
  return t === '' ? null : t;
}
