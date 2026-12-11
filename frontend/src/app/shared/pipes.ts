import { Pipe, PipeTransform } from '@angular/core';

/**
 * Round a decimal string half-up to `digits` places using BigInt (no binary
 * floating point) and add thousands separators. "4999.995" -> "5,000.00".
 */
export function formatDecimal(amount: string, digits = 2): string {
  const negative = amount.trim().startsWith('-');
  const abs = amount.trim().replace(/^[-+]/, '');
  const [intPart, fracPart = ''] = abs.split('.');
  const scaled = BigInt(
    (intPart || '0') + (fracPart + '0'.repeat(digits + 1)).slice(0, digits + 1),
  );
  let rounded = scaled / 10n;
  if (scaled % 10n >= 5n) rounded += 1n;
  const text = rounded.toString().padStart(digits + 1, '0');
  const whole = BigInt(text.slice(0, text.length - digits)).toLocaleString('en-US');
  const frac = digits > 0 ? `.${text.slice(text.length - digits)}` : '';
  const isZero = rounded === 0n;
  return `${negative && !isZero ? '-' : ''}${whole}${frac}`;
}

/**
 * Formats an exact decimal string from the API ("5000.0000") for display,
 * e.g. "EUR 5,000.00". Formatting only: no arithmetic on the client.
 */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(amount: string | number | null | undefined, currency = 'EUR', digits = 2): string {
    if (amount === null || amount === undefined || amount === '') return '—';
    if (!/^-?\d+(\.\d+)?$/.test(String(amount))) return String(amount);
    return `${currency} ${formatDecimal(String(amount), digits)}`;
  }
}

/** Integer quantity with thousands separators. */
@Pipe({ name: 'qty' })
export class QuantityPipe implements PipeTransform {
  transform(value: number | string | null | undefined): string {
    if (value === null || value === undefined || value === '') return '—';
    return Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
}

/** Signed quantity for stock movements (+60 / −5). */
@Pipe({ name: 'signedQty' })
export class SignedQuantityPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    const formatted = Math.abs(value).toLocaleString('en-US');
    return value > 0 ? `+${formatted}` : value < 0 ? `−${formatted}` : '0';
  }
}

/** Joins the non-empty parts of an address-like list: `[city, country] | join: ', '` → "Rotterdam, NL" or "—". */
@Pipe({ name: 'join' })
export class JoinPipe implements PipeTransform {
  transform(
    parts: ReadonlyArray<string | null | undefined>,
    separator = ', ',
    empty = '—',
  ): string {
    const text = parts.filter((p): p is string => !!p && p.trim() !== '').join(separator);
    return text || empty;
  }
}
