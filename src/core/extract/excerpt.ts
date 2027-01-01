import { LIMITS } from '../model/limits.js';

/** Validate an excerpt span [start,end) in UTF-16 code units (E17): bounds,
 *  non-empty, within excerpt limit, and neither boundary may split a surrogate pair. */
export function validateExcerptSpan(
  text: string,
  start: number,
  end: number,
): { ok: true; excerptText: string } | { ok: false; code: 'SPAN_INVALID' | 'SPAN_SURROGATE' | 'SPAN_TOO_LONG' } {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) {
    return { ok: false, code: 'SPAN_INVALID' };
  }
  const isHigh = (i: number): boolean => { const c = text.charCodeAt(i); return c >= 0xd800 && c <= 0xdbff; };
  const isLow = (i: number): boolean => { const c = text.charCodeAt(i); return c >= 0xdc00 && c <= 0xdfff; };
  if ((start > 0 && isHigh(start - 1) && isLow(start)) || (end < text.length && isHigh(end - 1) && isLow(end))) {
    return { ok: false, code: 'SPAN_SURROGATE' };
  }
  const excerptText = text.slice(start, end);
  if ([...excerptText].length > LIMITS.maxExcerptChars) return { ok: false, code: 'SPAN_TOO_LONG' };
  return { ok: true, excerptText };
}
