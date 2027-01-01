/** Exact rational arithmetic with BigInt (spec §8.1 EXACT_NUMERIC). No floating point. */

export interface Rational { n: bigint; d: bigint }

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) { const t = x % y; x = y; y = t; }
  return x === 0n ? 1n : x;
}

export function normalizeRational(n: bigint, d: bigint): Rational {
  if (d === 0n) throw new Error('zero denominator');
  let nn = n;
  let dd = d;
  if (dd < 0n) { nn = -nn; dd = -dd; }
  if (nn === 0n) return { n: 0n, d: 1n };
  const g = gcd(nn, dd);
  return { n: nn / g, d: dd / g };
}

export type NumericParse =
  | { ok: true; value: Rational }
  | { ok: false; reason: 'INVALID_FORMAT' | 'ZERO_DENOMINATOR' | 'TOO_LONG' | 'TOO_MANY_DIGITS' };

const MAX_INPUT_CODEPOINTS = 32;
const MAX_DIGITS_PER_COMPONENT = 12;
const MAX_FRACTION_DIGITS = 6;

function countDigits(s: string): number {
  let c = 0;
  for (const ch of s) if (ch >= '0' && ch <= '9') c++;
  return c;
}

/**
 * Parse: signed integer, signed decimal with dot, or fraction num/den (den>0,
 * exactly one slash). ASCII digits only. No exponent, comma, mixed numbers, units.
 */
export function parseExactNumeric(raw: string): NumericParse {
  const trimmed = raw.trim();
  if ([...trimmed].length > MAX_INPUT_CODEPOINTS) return { ok: false, reason: 'TOO_LONG' };
  if (trimmed.length === 0) return { ok: false, reason: 'INVALID_FORMAT' };

  // Fraction form: exactly one slash, signed parts, denominator unsigned>0 without sign? spec: denominator positive.
  if (trimmed.includes('/')) {
    const parts = trimmed.split('/');
    if (parts.length !== 2) return { ok: false, reason: 'INVALID_FORMAT' };
    const [ns, ds] = parts as [string, string];
    if (!/^[+-]?[0-9]+$/.test(ns) || !/^[0-9]+$/.test(ds)) return { ok: false, reason: 'INVALID_FORMAT' };
    if (countDigits(ns) > MAX_DIGITS_PER_COMPONENT || countDigits(ds) > MAX_DIGITS_PER_COMPONENT) return { ok: false, reason: 'TOO_MANY_DIGITS' };
    const den = BigInt(ds);
    if (den === 0n) return { ok: false, reason: 'ZERO_DENOMINATOR' };
    return { ok: true, value: normalizeRational(BigInt(ns), den) };
  }

  // Integer or decimal with dot. Reject exponent/comma/etc via strict regex.
  if (!/^[+-]?(?:[0-9]+|[0-9]*\.[0-9]+|[0-9]+\.[0-9]*)$/.test(trimmed)) return { ok: false, reason: 'INVALID_FORMAT' };
  if (countDigits(trimmed) > MAX_DIGITS_PER_COMPONENT) return { ok: false, reason: 'TOO_MANY_DIGITS' };
  const dot = trimmed.indexOf('.');
  if (dot === -1) {
    return { ok: true, value: normalizeRational(BigInt(trimmed), 1n) };
  }
  const intPart = trimmed.slice(0, dot);
  const fracPart = trimmed.slice(dot + 1);
  if (fracPart.length > MAX_FRACTION_DIGITS) return { ok: false, reason: 'TOO_MANY_DIGITS' };
  const neg = intPart.startsWith('-');
  const intDigits = neg || intPart.startsWith('+') ? intPart.slice(1) : intPart;
  const allDigits = (intDigits === '' ? '0' : intDigits) + fracPart;
  const numerator = BigInt(allDigits === '' ? '0' : allDigits) * (neg ? -1n : 1n);
  const denominator = 10n ** BigInt(fracPart.length);
  return { ok: true, value: normalizeRational(numerator, denominator) };
}

export function rationalsEqual(a: Rational, b: Rational): boolean {
  const na = normalizeRational(a.n, a.d);
  const nb = normalizeRational(b.n, b.d);
  return na.n === nb.n && na.d === nb.d;
}

export function rationalToStrings(r: Rational): { n: string; d: string } {
  const norm = normalizeRational(r.n, r.d);
  return { n: norm.n.toString(), d: norm.d.toString() };
}
