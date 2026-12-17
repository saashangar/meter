/**
 * Money and quantities are exact decimals. They are parsed from strings or
 * numbers into scaled integers (BigInt), computed, and rounded half up once.
 */

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

/** `value` × 10^decimals as an integer, rounded half up past `decimals`. */
export function scaled(value: string | number, decimals: number): bigint {
  const text =
    typeof value === 'number' ? numberToPlain(value) : String(value).trim();
  const match = DECIMAL.exec(text);
  if (!match) throw new Error(`Not a decimal number: ${value}`);
  const [, sign, whole, fraction = ''] = match;
  const kept = fraction.slice(0, decimals).padEnd(decimals, '0');
  let result = BigInt(whole + kept);
  if ((fraction[decimals] ?? '0') >= '5') result += 1n;
  return sign ? -result : result;
}

function numberToPlain(value: number): string {
  if (!Number.isFinite(value)) throw new Error(`Not a finite number: ${value}`);
  // toFixed avoids exponent notation; 12 places covers every scale used here
  return value.toFixed(12).replace(/\.?0+$/, '');
}

/** Integer division rounded half up (away from zero for negatives). */
export function roundDiv(value: bigint, divisor: bigint): bigint {
  const half = divisor / 2n;
  return value >= 0n
    ? (value + half) / divisor
    : -((-value + half) / divisor);
}

export const MICROS = 6;
export const toMicros = (value: string | number) => scaled(value, MICROS);
export const fromMicros = (micros: bigint) => Number(micros) / 1_000_000;
export const toCents = (value: string | number) => scaled(value, 2);
export const fromCents = (cents: bigint) => Number(cents) / 100;
export const microsToCents = (micros: bigint) => roundDiv(micros, 10_000n);
