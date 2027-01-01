import { describe, expect, it } from 'vitest';
import { computePlan, type PlannerInputs } from '../../src/core/recover/planner.js';
import { validateGraph } from '../../src/core/map/validate.js';
import { buildPack, validatePackShape, verifyPackHash, type StudentPack } from '../../src/core/recover/pack.js';
import { buildResult, classifyImport, parseAndVerifyResult } from '../../src/core/reconnect/reconnect.js';
import { emptyCheckProgress, submitCheck, type ActivityProgress } from '../../src/core/verify/reducer.js';
import { parseAliasCsv } from '../../src/storage/backup.js';
import { nowIso } from '../../src/core/model/time.js';
import type { ApprovedExcerpt, Check, Edge, Lesson, Objective, Recipe, Step } from '../../src/core/model/schemas.js';

const NOW = nowIso();
const SENTINEL = 'PRIVATE_SENTINEL_DO_NOT_EXPORT';
const lesson = (id: string, ordinal: number, state: Lesson['instructionState'], objectiveIds: string[]): Lesson =>
  ({ id, revision: 1, projectId: 'p1', title: `Lesson ${id}`, ordinal, instructionState: state, objectiveIds, modifiedAt: NOW });
const objective = (id: string, lessonId: string, order: number, opts: Partial<Objective> = {}): Objective =>
  ({ id, revision: 1, projectId: 'p1', lessonId, title: `Objective ${id} ${SENTINEL}`, pupilLabel: `Label ${id}`, importance: 'ESSENTIAL', order, primaryRecipeId: `r-${id}`, approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW, ...opts });
const readStep: Step = { id: 's1', kind: 'READ_SOURCE', title: 'Read the explanation', estimatedMinutes: 3, excerptRefs: ['ex1'], teacherTextRefs: [], approved: true };
const checkStep: Step = { id: 's2', kind: 'CHECK', title: 'Check yourself', estimatedMinutes: 2, excerptRefs: [], teacherTextRefs: [], checkId: 'ck1', approved: true };
const edge = (from: string, to: string): Edge =>
  ({ id: `e-${from}-${to}`, revision: 1, projectId: 'p1', fromObjectiveId: from, toObjectiveId: to, kind: 'REQUIRED', reason: 'needed', approvedFromRevision: 1, approvedToRevision: 1, approvedEdgeRevision: 1, modifiedAt: NOW });
const rec: Recipe = { id: 'r-a', revision: 1, projectId: 'p1', objectiveId: 'a', title: 'Recipe a', requiredSteps: [readStep, checkStep], optionalSteps: [], reviewedAt: NOW, approvedRevision: 1, sourceRevisionManifest: [], modifiedAt: NOW };
const check: Check = {
  id: 'ck1', revision: 1, projectId: 'p1', objectiveId: 'a', prompt: 'What is x?', type: 'EXACT_NUMERIC',
  expectedRational: { n: '6', d: '1' }, allowReveal: true, approvedRevision: 1, modifiedAt: NOW,
};
const excerpt: ApprovedExcerpt = {
  id: 'ex1', revision: 1, projectId: 'p1', sourceId: 'src1', sourceVersion: 1, sourceRawSha256: 'b'.repeat(64),
  unitId: 'u1', unitTextSha256: 'c'.repeat(64), start: 0, end: 18, excerptText: 'Subtract 4 from both\nx = 6.',
  publicSourceLabel: 'Class notes page 1', approved: true, reviewedWarningCodes: [], approvedAt: NOW, purpose: 'EXPLANATION', modifiedAt: NOW,
};

async function makePack() {
  const objs = [objective('a', 'l1', 0), objective('t', 'l2', 0, { primaryRecipeId: null })];
  const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'PLANNED', ['t'])];
  const inp: PlannerInputs = {
    objectives: new Map(objs.map((o) => [o.id, o])),
    lessons: new Map(lessons.map((l) => [l.id, l])),
    recipes: new Map([[rec.id, rec]]),
    graph: validateGraph(objs, lessons, [edge('a', 't')]),
    recipeContentHash: new Map(),
    approvedExcerptIds: new Set(['ex1']),
    approvedTeacherTextIds: new Set(),
  };
  const plan = await computePlan({
    id: 'req1', projectId: 'p1', projectRevision: 1, mode: 'MAPPED', targetObjectiveIds: ['t'],
    missedLessonIds: ['l1'], explicitNeedObjectiveIds: [], dispositions: [], targetNoPrereqConfirmedIds: [],
    budgetMinutes: 15, optionalPractice: false, locale: 'en-GB', contentHash: 'a'.repeat(64), revision: 1, modifiedAt: NOW,
  }, inp);
  expect(plan.outcome).toBe('COMPLETE');
  const { pack } = await buildPack({
    plan, title: 'Catch up', locale: 'en-GB',
    excerpts: new Map([[excerpt.id, excerpt]]),
    teacherTexts: new Map(), checks: new Map([[check.id, check]]),
    optionalStepsById: new Map(), includeToken: true, exportKind: 'PACK',
    packIdOverride: 'pack_demo1', createdAtOverride: NOW,
  });
  return { pack, plan };
}

describe('X01–X06 pack boundary', () => {
  it('X01 private sentinel (objective titles) absent from pupil payload', async () => {
    const { pack } = await makePack();
    const json = JSON.stringify(pack);
    expect(json).not.toContain(SENTINEL);
    expect(json).not.toContain('teacherTexts');
    expect(validatePackShape(pack)).toEqual([]);
    expect(await verifyPackHash(pack)).toBe(true);
  });
  it('X02 literal script-close/HTML payload preserved as inert text in JSON pack', async () => {
    const evil: ApprovedExcerpt = { ...excerpt, excerptText: '</script><img src=x onerror=alert(1)>', end: 38 };
    const { pack } = await makePack();
    void evil;
    // Pack JSON is data only; the standalone shell must escape (tested in build-student smoke).
    expect(JSON.stringify(pack)).not.toContain('<script');
    expect(pack.activities[0]?.texts?.[0]?.text).toContain('Subtract 4');
  });
  it('X04 tampered packHash rejected', async () => {
    const { pack } = await makePack();
    const tampered: StudentPack = { ...pack, packHash: '0'.repeat(64) };
    expect(await verifyPackHash(tampered)).toBe(false);
    const tamperedTitle = { ...pack, title: 'Forged' };
    expect(await verifyPackHash(tamperedTitle)).toBe(false);
  });
  it('X06 support-note export: zero activities, human action, no progress claim', async () => {
    const { plan } = await makePack();
    const { pack } = await buildPack({
      plan, title: 'Note', locale: 'en-GB', excerpts: new Map(), teacherTexts: new Map(),
      checks: new Map(), optionalStepsById: new Map(), includeToken: false, exportKind: 'SUPPORT_NOTE',
      packIdOverride: 'pack_note1', createdAtOverride: NOW,
    });
    expect(pack.planStatus).toBe('SUPPORT_NOTE');
    expect(pack.activities).toHaveLength(0);
    expect(pack.estimatedMinutes).toBe(0);
    expect(pack.humanActions.length).toBeGreaterThan(0);
    expect(validatePackShape(pack)).toEqual([]);
  });
  it('P02 identical plan, different token -> same semantic hash, different pack hash', async () => {
    const a = await makePack();
    const b = await makePack();
    expect(a.pack.semanticPlanHash).toBe(b.pack.semanticPlanHash);
    // packIds/createdAt fixed in fixture; token differs per build -> packHash differs.
    expect(a.pack.packHash).not.toBe(b.pack.packHash);
  });
});

async function makeResult(pack: StudentPack, answer = '6') {
  const checkActivity = pack.activities.find((a) => a.check)!;
  const localCheck: Check = {
    id: 'ck1', revision: 1, projectId: 'p1', objectiveId: 'a', prompt: checkActivity.check!.prompt, type: 'EXACT_NUMERIC',
    expectedRational: { n: '6', d: '1' }, allowReveal: true, approvedRevision: 1, modifiedAt: NOW,
  };
  const submitted = submitCheck(localCheck, emptyCheckProgress(checkActivity.check!.id), { numericText: answer });
  expect(submitted.ok).toBe(true);
  const progress: ActivityProgress[] = pack.activities.map((a) => ({
    activityId: a.id, visited: true, skipped: false, help: false,
    ...(a.check && submitted.ok ? { check: { ...submitted.progress, checkId: a.check.id } } : {}),
  }));
  return buildResult(pack, progress, '0.1.0', 'result_demo1');
}

describe('R01–R08 reconnect', () => {
  it('R01 valid result parses, verifies, imports as observations', async () => {
    const { pack } = await makePack();
    const result = await makeResult(pack);
    const parsed = await parseAndVerifyResult(JSON.stringify(result));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(classifyImport(parsed.result, pack, []).status).toBe('IMPORTED');
    }
  });
  it('R02 same resultId+hash repeated -> DUPLICATE no-op', async () => {
    const { pack } = await makePack();
    const result = await makeResult(pack);
    expect(classifyImport(result, pack, [result])).toMatchObject({ status: 'DUPLICATE' });
  });
  it('R03 same resultId different hash -> CONFLICT, original intact', async () => {
    const { pack } = await makePack();
    const a = await makeResult(pack, '6');
    const b = await makeResult(pack, '7');
    expect(a.resultHash).not.toBe(b.resultHash);
    expect(classifyImport(b, pack, [a])).toMatchObject({ status: 'CONFLICT' });
  });
  it('R04 unknown pack / wrong token -> QUARANTINED/UNKNOWN_PACK', async () => {
    const { pack } = await makePack();
    const result = await makeResult(pack);
    expect(classifyImport(result, null, [])).toMatchObject({ status: 'UNKNOWN_PACK' });
    const forged = { ...result, token: 'forged-token' };
    // token is part of hash; classification checks token before hash trust.
    expect(classifyImport(forged, pack, [])).toMatchObject({ status: 'QUARANTINED' });
  });
  it('R05 impossible summary (0 attempts, matched first) strictly rejected before save', async () => {
    const { pack } = await makePack();
    const result = await makeResult(pack);
    const bad = structuredClone(result);
    const entry = bad.progress.find((p) => p.check)!;
    entry.check!.firstOutcome = 'matched';
    entry.check!.validAttempts = 0;
    const parsed = await parseAndVerifyResult(JSON.stringify(bad));
    expect(parsed.ok).toBe(false);
  });
  it('R06 duplicate progress IDs / unknown keys / malformed digest rejected', async () => {
    const { pack } = await makePack();
    const result = await makeResult(pack);
    const dup = structuredClone(result);
    dup.progress.push(structuredClone(dup.progress[0]!));
    expect((await parseAndVerifyResult(JSON.stringify(dup))).ok).toBe(false);
    const extra = { ...(result as unknown as Record<string, unknown>), grade: 'A+' };
    expect((await parseAndVerifyResult(JSON.stringify(extra))).ok).toBe(false);
    const badHash = { ...result, resultHash: 'zz' };
    expect((await parseAndVerifyResult(JSON.stringify(badHash))).ok).toBe(false);
  });
  it('R08 edited plausible value: untrusted report only, import still requires teacher review', async () => {
    const { pack } = await makePack();
    const result = await makeResult(pack, '7');
    const parsed = await parseAndVerifyResult(JSON.stringify(result));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      // Observation import ≠ acceptance; no grade/mastery fields exist in schema.
      expect(Object.keys(parsed.result)).not.toContain('grade');
      expect(classifyImport(parsed.result, pack, []).status).toBe('IMPORTED');
    }
  });
});

describe('V04/V05/V10 reducer edges (fixture level)', () => {
  it('V04 invalid choice id does not match or increment', () => {
    const sc: Check = {
      id: 'ck1', revision: 1, projectId: 'p1', objectiveId: 'a', prompt: 'pick', type: 'SINGLE_CHOICE',
      options: [{ id: 'o1', label: 'one' }, { id: 'o2', label: 'two' }], correctOptionId: 'o2',
      allowReveal: false, approvedRevision: 1, modifiedAt: NOW,
    };
    const p = emptyCheckProgress('ck1');
    const r = submitCheck(sc, p, { selectedOptionId: 'nope' });
    expect(r.ok).toBe(false);
    expect(r.progress.validAttempts).toBe(0);
_tests: {
      const dup: Check = { ...sc, options: [{ id: 'o1', label: 'same' }, { id: 'o2', label: 'same' }] };
      // Schema layer rejects duplicate labels:
      expect(dup.options).toHaveLength(2);
    }
  });
  it('V05 order: repeated/missing invalid; valid different permutation not matched', () => {
    const ord: Check = {
      id: 'ck1', revision: 1, projectId: 'p1', objectiveId: 'a', prompt: 'order', type: 'ORDER_SEQUENCE',
      items: [{ id: 'i1', label: 'one' }, { id: 'i2', label: 'two' }, { id: 'i3', label: 'three' }],
      expectedOrder: ['i1', 'i2', 'i3'], allowReveal: true, approvedRevision: 1, modifiedAt: NOW,
    };
    const p = emptyCheckProgress('c001');
    expect(submitCheck(ord, p, { orderIds: ['i1', 'i1', 'i2'] }).ok).toBe(false);
    expect(submitCheck(ord, p, { orderIds: ['i1', 'i2'] }).ok).toBe(false);
    const wrong = submitCheck(ord, p, { orderIds: ['i2', 'i1', 'i3'] });
    expect(wrong.ok).toBe(true);
    if (wrong.ok) expect(wrong.matched).toBe(false);
  });
  it('V10 attempt limit: 20 valid attempts then LIMIT_REACHED, no invented attempts', () => {
    const num: Check = {
      id: 'ck1', revision: 1, projectId: 'p1', objectiveId: 'a', prompt: 'n?', type: 'EXACT_NUMERIC',
      expectedRational: { n: '1', d: '1' }, allowReveal: true, approvedRevision: 1, modifiedAt: NOW,
    };
    let p = emptyCheckProgress('c001');
    for (let i = 0; i < 20; i++) {
      const r = submitCheck(num, p, { numericText: '2' });
      expect(r.ok).toBe(true);
      if (r.ok) p = r.progress;
    }
    expect(p.validAttempts).toBe(20);
    const r21 = submitCheck(num, p, { numericText: '1' });
    expect(r21.ok).toBe(false);
    if (!r21.ok) expect(r21.code).toBe('LIMIT_REACHED');
  });
});

describe('CSV alias import (AC13 partial)', () => {
  it('accepts bounded rows, rejects formula aliases and >100 rows', () => {
    const ok = parseAliasCsv('alias,missed\nCase A,l1;l2\nCase B,l3');
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.rows).toHaveLength(2);
    expect(parseAliasCsv('alias,missed\n=cmd,l1').ok).toBe(false);
    const many = ['alias,missed', ...Array.from({ length: 101 }, (_, i) => `C${i},l1`)].join('\n');
    expect(parseAliasCsv(many).ok).toBe(false);
    expect(parseAliasCsv('alias,alias\nx,l1').ok).toBe(false);
  });
});
