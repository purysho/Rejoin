import { describe, expect, it } from 'vitest';
import { parseExactNumeric, rationalsEqual, normalizeRational } from '../../src/core/verify/rational.js';
import { emptyCheckProgress, submitCheck, validateCheckProgressInvariants } from '../../src/core/verify/reducer.js';
import type { Check } from '../../src/core/model/schemas.js';

const numericCheck = (n: string, d: string): Check => ({
  id: 'c1', revision: 1, projectId: 'p1', objectiveId: 'o1', prompt: 'x?', type: 'EXACT_NUMERIC',
  expectedRational: { n, d }, allowReveal: true, approvedRevision: 1, modifiedAt: '',
});

describe('V01–V03 rational exact numeric', () => {
  it('V01 1/2 == 0.50 == +0.5', () => {
    const expected = { n: 1n, d: 2n };
    for (const s of ['1/2', '0.50', '+0.5', ' 0.5 ']) {
      const p = parseExactNumeric(s);
      expect(p.ok).toBe(true);
      if (p.ok) expect(rationalsEqual(p.value, expected)).toBe(true);
    }
  });
  it('V02 invalid forms rejected not wrong', () => {
    for (const s of ['1/0', 'NaN', '2e2', '1,5', 'abc', '1/2/3', '']) {
      expect(parseExactNumeric(s).ok).toBe(false);
    }
    expect(parseExactNumeric('x'.repeat(40))).toEqual({ ok: false, reason: 'TOO_LONG' });
  });
  it('V03 -0 == 0, -3/6 == -0.5', () => {
    const a = parseExactNumeric('-0'); const b = parseExactNumeric('0');
    expect(a.ok && b.ok && rationalsEqual(a.value, b.value)).toBe(true);
    const c = parseExactNumeric('-3/6'); const d = parseExactNumeric('-0.5');
    expect(c.ok && d.ok && rationalsEqual(c.value, d.value)).toBe(true);
    expect(normalizeRational(-3n, 6n)).toEqual({ n: -1n, d: 2n });
  });
});

describe('V04–V10 reducer semantics', () => {
  it('V06 first wrong then correct: firstIndependent not_matched, laterMatched', () => {
    const check = numericCheck('7', '1');
    let p = emptyCheckProgress('c1');
    const r1 = submitCheck(check, p, { numericText: '8' });
    expect(r1.ok).toBe(true); if (r1.ok) p = r1.progress;
    expect(p.firstIndependent).toBe('not_matched');
    const r2 = submitCheck(check, p, { numericText: '7' });
    expect(r2.ok).toBe(true); if (r2.ok) p = r2.progress;
    expect(p.firstIndependent).toBe('not_matched');
    expect(p.laterMatched).toBe(true);
    expect(p.lastOutcome).toBe('matched');
    expect(validateCheckProgressInvariants(p)).toEqual([]);
  });
  it('V07 hint before first: firstIndependent none', () => {
    const check = numericCheck('7', '1');
    const p0 = emptyCheckProgress('c1');
    const r = submitCheck(check, p0, { numericText: '7' }, { hintUsedBefore: true, anyHint: true });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.progress.firstIndependent).toBe('none');
      expect(r.progress.firstOutcome).toBe('matched');
      expect(r.progress.hintBeforeFirst).toBe(true);
    }
  });
  it('V08 reveal after correct: first remains matched, anyReveal true', () => {
    const check = numericCheck('7', '1');
    let p = emptyCheckProgress('c1');
    const r1 = submitCheck(check, p, { numericText: '7' });
    if (r1.ok) p = r1.progress;
    expect(p.firstIndependent).toBe('matched');
    const r2 = submitCheck(check, p, { numericText: '7' }, { anyReveal: true });
    if (r2.ok) p = r2.progress;
    expect(p.firstIndependent).toBe('matched');
    expect(p.anyReveal).toBe(true);
  });
  it('V09 human check: zero attempts, no correctness', () => {
    const check: Check = {
      id: 'c1', revision: 1, projectId: 'p1', objectiveId: 'o1', prompt: 'Discuss', type: 'HUMAN_CHECK',
      allowReveal: false, approvedRevision: 1, modifiedAt: '',
    };
    const r = submitCheck(check, emptyCheckProgress('c1'), {});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.progress.validAttempts).toBe(0);
  });
  it('invalid numeric input does not increment attempts', () => {
    const check = numericCheck('7', '1');
    const r = submitCheck(check, emptyCheckProgress('c1'), { numericText: '2e2' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('INVALID_INPUT');
      expect(r.progress.validAttempts).toBe(0);
    }
  });
});
