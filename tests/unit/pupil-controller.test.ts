import { describe, expect, it } from 'vitest';
import { buildFourFormatPack } from '../fixtures/four-format-pack.js';
import { pupilReduce, initialPupilState, progressEntries, type PupilState } from '../../src/student/controller.js';
import { buildResult, parseAndVerifyResult, classifyImport } from '../../src/core/reconnect/reconnect.js';
import { APP_VERSION } from '../../src/core/model/limits.js';

/** R02/X03 parity: hosted controller and standalone bundle run the SAME reducer.
 * The standalone bundle is this controller compiled by esbuild (see
 * scripts/bundle-student.mjs + src/student/standaloneBundle.ts), so driving
 * the reducer here is the unit-level parity proof; the file:// Playwright
 * test (tests/e2e/standalone-file.spec.ts) proves the bundled copy end-to-end. */
describe('shared pupil controller (hosted == standalone semantics)', () => {
  it('drives all four check formats and produces a verifiable result with no raw answers', async () => {
    const pack = await buildFourFormatPack();
    const types = pack.activities.map((a) => a.check?.type).filter(Boolean);
    expect(types).toContain('SINGLE_CHOICE');
    expect(types).toContain('ORDER_SEQUENCE');
    expect(types).toContain('EXACT_NUMERIC');
    expect(types).toContain('HUMAN_CHECK');

    let s: PupilState = initialPupilState(pack);
    const act = (a: Parameters<typeof pupilReduce>[2]): void => { s = pupilReduce(pack, s, a); };
    const gotoCheck = (type: string): void => {
      const i = pack.activities.findIndex((a) => a.check?.type === type);
      expect(i).toBeGreaterThanOrEqual(0);
      act({ type: 'goto', idx: i });
    };

    // READ_SOURCE activity: mark tried.
    act({ type: 'markTried' });
    // SINGLE_CHOICE: hint first (assisted), wrong answer, then correct.
    gotoCheck('SINGLE_CHOICE');
    const scId = pack.activities[s.idx]!.id;
    act({ type: 'hint' });
    act({ type: 'answer', id: scId, value: 'o1' });
    act({ type: 'submit' });
    expect(s.feedback[scId]).not.toContain('Matched');
    expect(s.progress[scId]?.check?.firstIndependent).toBe('none'); // hint before first
    act({ type: 'answer', id: scId, value: 'o2' });
    act({ type: 'submit' });
    expect(s.feedback[scId]).toContain('Matched');
    expect(s.progress[scId]?.check?.validAttempts).toBe(2);
    expect(s.progress[scId]?.check?.laterMatched).toBe(true);
    // ORDER_SEQUENCE: move items to expected order via controller actions.
    gotoCheck('ORDER_SEQUENCE');
    const ordId = pack.activities[s.idx]!.id;
    const ordCheck = pack.activities[s.idx]!.check!;
    const target = ordCheck.expectedOrder!;
    const startIds = ordCheck.items!.map((i) => i.id);
    act({ type: 'order', id: ordId, ids: startIds });
    act({ type: 'submit' }); // wrong order first
    expect(s.progress[ordId]?.check?.firstOutcome).toBe('not_matched');
    act({ type: 'order', id: ordId, ids: target });
    act({ type: 'submit' });
    expect(s.feedback[ordId]).toContain('Matched');
    // EXACT_NUMERIC: decimal equivalent of 14, then fraction form on retry path.
    gotoCheck('EXACT_NUMERIC');
    const numId = pack.activities[s.idx]!.id;
    act({ type: 'answer', id: numId, value: '28/2' });
    act({ type: 'submit' });
    expect(s.feedback[numId]).toContain('Matched');
    // HUMAN_CHECK: tried (no attempts recorded).
    gotoCheck('HUMAN_CHECK');
    act({ type: 'human', state: 'tried' });
    const humId = pack.activities[s.idx]!.id;
    expect(s.progress[humId]?.check?.humanState).toBe('tried');
    expect(s.progress[humId]?.check?.validAttempts).toBe(0);
    // help + skip paths still work.
    act({ type: 'goto', idx: 0 });
    act({ type: 'needHelp' });
    expect(s.progress[pack.activities[0]!.id]?.help).toBe(true);

    const entries = progressEntries(pack, s);
    const result = await buildResult(pack, entries, APP_VERSION, 'result_parity_1');
    const json = JSON.stringify(result);
    // No raw answers leak into the result file.
    expect(json).not.toContain('28/2');
    expect(json).not.toContain('"o2"');
    const parsed = await parseAndVerifyResult(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.result.appVersion).toBe(APP_VERSION);
      expect(classifyImport(parsed.result, pack, [])).toMatchObject({ status: 'IMPORTED' });
      expect(classifyImport(parsed.result, pack, [parsed.result])).toMatchObject({ status: 'DUPLICATE' });
      // Conflict: same resultId, tampered progress -> still hash-verifies after rebuild? classify compares observations.
      const tampered = { ...parsed.result, progress: parsed.result.progress.map((p, i) => i === 0 ? { ...p, visited: !p.visited } : p) };
      const { buildResult: br } = await import('../../src/core/reconnect/reconnect.js');
      void br;
      // Rebuild a valid-hash result with same ID but different observations -> CONFLICT.
      const conflict = await buildResult(pack, parsed.result.progress.map((p, i) => i === 0 ? { ...p, visited: !p.visited, skipped: p.visited } : p) as never, APP_VERSION, parsed.result.resultId);
      expect(classifyImport(conflict, pack, [parsed.result])).toMatchObject({ status: 'CONFLICT' });
      void tampered;
    }
    // Determinism: same state -> same entries.
    expect(JSON.stringify(progressEntries(pack, s))).toBe(JSON.stringify(entries));
  });
});
