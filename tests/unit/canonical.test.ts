import { describe, expect, it } from 'vitest';
import { canonicalStringify, strictParseJson } from '../../src/core/model/canonical.js';
import { sha256Bytes, sha256Hex, toHex } from '../../src/core/model/hash.js';

describe('canonical JSON', () => {
  it('sorts keys by UTF-16 code unit, compact', () => {
    expect(canonicalStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });
  it('canonicalises -0 to 0', () => {
    expect(canonicalStringify({ x: -0 })).toBe('{"x":0}');
  });
  it('rejects dangerous keys', () => {
    expect(() => canonicalStringify(JSON.parse('{"__proto__":1}'))).toThrow(/Dangerous/);
  });
  it('rejects non-finite numbers', () => {
    expect(() => canonicalStringify({ x: Number.POSITIVE_INFINITY })).toThrow();
  });
  it('rejects unpaired surrogates', () => {
    expect(() => canonicalStringify({ x: '\uD800' })).toThrow(/surrogate/i);
  });
});

describe('strictParseJson', () => {
  it('rejects duplicate keys', () => {
    expect(() => strictParseJson('{"a":1,"a":2}')).toThrow(/Duplicate/);
  });
  it('rejects dangerous keys at any depth', () => {
    expect(() => strictParseJson('{"a":{"__proto__":1}}')).toThrow(/Dangerous/);
  });
  it('accepts valid JSON and converts -0', () => {
    expect(strictParseJson('{"a":-0}')).toEqual({ a: 0 });
  });
});

describe('sha256', () => {
  it('matches known vector for "abc"', async () => {
    const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(toHex(sha256Bytes(new TextEncoder().encode('abc')))).toBe(expected);
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(expected);
  });
  it('matches empty-string vector', () => {
    expect(toHex(sha256Bytes(new Uint8Array(0)))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});
