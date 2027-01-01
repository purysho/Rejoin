import { LIMITS } from './limits.js';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export class CanonicalError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function hasUnpairedSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const cu = s.charCodeAt(i);
    if (cu >= 0xd800 && cu <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    } else if (cu >= 0xdc00 && cu <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function assertWellFormedString(s: string, where: string): void {
  if (hasUnpairedSurrogate(s)) {
    throw new CanonicalError('UNPAIRED_SURROGATE', `Unpaired surrogate in ${where}`);
  }
}

/**
 * Canonical JSON: object keys sorted by UTF-16 code unit, compact,
 * JSON.stringify-compatible string escaping, -0 -> 0. Rejects dangerous
 * keys, non-finite numbers, undefined/functions/symbols/bigints, cycles,
 * unpaired surrogates, and depth beyond the bound (RJ-SRS-001 §4.1).
 */
export function canonicalStringify(value: unknown): string {
  const seen = new Set<object>();
  const walk = (v: unknown, depth: number): string => {
    if (depth > LIMITS.maxJsonDepth) throw new CanonicalError('TOO_DEEP', 'JSON depth exceeded');
    if (v === null) return 'null';
    switch (typeof v) {
      case 'boolean':
        return v ? 'true' : 'false';
      case 'number': {
        if (!Number.isFinite(v)) throw new CanonicalError('NON_FINITE', 'Non-finite number');
        if (Object.is(v, -0)) return '0';
        return JSON.stringify(v);
      }
      case 'string':
        assertWellFormedString(v, 'string value');
        return JSON.stringify(v);
      case 'object': {
        if (seen.has(v)) throw new CanonicalError('CYCLE', 'Cyclic value');
        seen.add(v);
        try {
          if (Array.isArray(v)) {
            return `[${v.map((item) => walk(item, depth + 1)).join(',')}]`;
          }
          const keys = Object.keys(v as Record<string, unknown>).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
          const parts: string[] = [];
          for (const key of keys) {
            if (DANGEROUS_KEYS.has(key)) throw new CanonicalError('DANGEROUS_KEY', `Dangerous key: ${key}`);
            assertWellFormedString(key, 'object key');
            parts.push(`${JSON.stringify(key)}:${walk((v as Record<string, unknown>)[key], depth + 1)}`);
          }
          return `{${parts.join(',')}}`;
        } finally {
          seen.delete(v);
        }
      }
      default:
        throw new CanonicalError('UNSUPPORTED_TYPE', `Unsupported canonical type: ${typeof v}`);
    }
  };
  return walk(value, 0);
}

/**
 * Strict JSON parse for untrusted input: tokenizes object keys so duplicate
 * keys and dangerous keys are rejected before any object is constructed.
 * Returns a null-prototype-safe plain value (we rebuild into objects only
 * via Object.create(null)-free plain objects after validation — callers use
 * our validators, not raw access, for envelopes).
 */
export function strictParseJson(text: string): unknown {
  assertWellFormedString(text, 'JSON text');
  let i = 0;
  const n = text.length;
  const fail = (msg: string): never => {
    throw new CanonicalError('BAD_JSON', msg);
  };
  const skipWs = (): void => {
    while (i < n && (text[i] === ' ' || text[i] === '\n' || text[i] === '\r' || text[i] === '\t')) i++;
  };
  const parseString = (): string => {
    if (text[i] !== '"') fail('Expected string');
    i++;
    let out = '';
    while (i < n) {
      const ch = text[i]!;
      if (ch === '"') {
        i++;
        return out;
      }
      if (ch === '\\') {
        i++;
        const esc = text[i];
        if (esc === '"' || esc === '\\' || esc === '/') { out += esc; i++; }
        else if (esc === 'b') { out += '\b'; i++; }
        else if (esc === 'f') { out += '\f'; i++; }
        else if (esc === 'n') { out += '\n'; i++; }
        else if (esc === 'r') { out += '\r'; i++; }
        else if (esc === 't') { out += '\t'; i++; }
        else if (esc === 'u') {
          const hex = text.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('Bad unicode escape');
          const code = parseInt(hex, 16);
          i += 5;
          // Combine surrogate pairs so the decoded string is well-formed or rejected below.
          if (code >= 0xd800 && code <= 0xdbff && text[i] === '\\' && text[i + 1] === 'u') {
            const hex2 = text.slice(i + 2, i + 6);
            if (/^[0-9a-fA-F]{4}$/.test(hex2)) {
              const low = parseInt(hex2, 16);
              if (low >= 0xdc00 && low <= 0xdfff) {
                out += String.fromCharCode(code, low);
                i += 6;
                continue;
              }
            }
          }
          if (code >= 0xd800 && code <= 0xdbff) fail('Unpaired surrogate escape');
          if (code >= 0xdc00 && code <= 0xdfff) fail('Unpaired surrogate escape');
          out += String.fromCharCode(code);
        } else fail(`Bad escape: ${esc ?? ''}`);
      } else {
        if (ch.charCodeAt(0) < 0x20) fail('Control char in string');
        out += ch;
        i++;
      }
    }
    return fail('Unterminated string');
  };
  const parseValue = (depth: number): unknown => {
    if (depth > LIMITS.maxJsonDepth) fail('JSON too deep');
    skipWs();
    const ch = text[i];
    if (ch === '{') {
      i++;
      const obj: Record<string, unknown> = {};
      const keys = new Set<string>();
      skipWs();
      if (text[i] === '}') { i++; return obj; }
      for (;;) {
        skipWs();
        const key = parseString();
        if (DANGEROUS_KEYS.has(key)) fail(`Dangerous key: ${key}`);
        if (keys.has(key)) fail(`Duplicate key: ${key}`);
        keys.add(key);
        skipWs();
        if (text[i] !== ':') fail('Expected colon');
        i++;
        obj[key] = parseValue(depth + 1);
        skipWs();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return obj; }
        fail('Expected , or } in object');
      }
    }
    if (ch === '[') {
      i++;
      const arr: unknown[] = [];
      skipWs();
      if (text[i] === ']') { i++; return arr; }
      for (;;) {
        arr.push(parseValue(depth + 1));
        skipWs();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return arr; }
        fail('Expected , or ] in array');
      }
    }
    if (ch === '"') return parseString();
    if (text.startsWith('true', i)) { i += 4; return true; }
    if (text.startsWith('false', i)) { i += 5; return false; }
    if (text.startsWith('null', i)) { i += 4; return null; }
    const m = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(text.slice(i));
    if (m === null) throw new CanonicalError('BAD_JSON', 'Bad literal');
    const matched: string = m[0]!;
    i += matched.length;
    const num = Number(matched);
    if (!Number.isFinite(num)) fail('Non-finite number');
    return Object.is(num, -0) ? 0 : num;
  };
  const value = parseValue(0);
  skipWs();
  if (i !== n) fail('Trailing characters');
  return value;
}

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}
