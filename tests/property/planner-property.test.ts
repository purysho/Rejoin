import { describe, expect, it } from 'vitest';
import { computePlan, type PlannerInputs } from '../../src/core/recover/planner.js';
import { oracleValidatePlan } from '../../src/core/recover/oracle-check.js';
import { validateGraph } from '../../src/core/map/validate.js';
import { parseExactNumeric, normalizeRational, rationalsEqual } from '../../src/core/verify/rational.js';
import { nowIso } from '../../src/core/model/time.js';
import type { Edge, Lesson, Objective, PlanningRequest, Recipe, Step } from '../../src/core/model/schemas.js';
import { validatePlanningRequest } from '../../src/core/model/schemas.js';
import { buildResult, parseAndVerifyResult } from '../../src/core/reconnect/reconnect.js';
import { buildFourFormatPack } from '../fixtures/four-format-pack.js';
import { initialPupilState, progressEntries } from '../../src/student/controller.js';
import { APP_VERSION } from '../../src/core/model/limits.js';

const NOW = nowIso();

/** Deterministic seeded PRNG (mulberry32) — reproducible property runs. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: () => number, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));

interface Gen {
  objectives: Objective[]; lessons: Lesson[]; edges: Edge[]; recipes: Recipe[]; target: string;
}
function genGraph(r: () => number): Gen {
  const n = int(r, 2, 8); // prerequisites + 1 target
  const objectives: Objective[] = [];
  const lessons: Lesson[] = [];
  const edges: Edge[] = [];
  const recipes: Recipe[] = [];
  // One lesson per node keeps chronology simple: node i in lesson i+1.
  for (let i = 0; i <= n; i++) {
    const id = i === n ? 't' : `o${i}`;
    const lid = `l${i}`;
    lessons.push({ id: lid, revision: 1, projectId: 'p1', title: `L${i}`, ordinal: i, instructionState: i === n ? 'PLANNED' : 'TAUGHT', objectiveIds: [id], modifiedAt: NOW });
    objectives.push({
      id, revision: 1, projectId: 'p1', lessonId: lid, title: `O ${id}`, pupilLabel: `Label ${id}`,
      importance: 'ESSENTIAL', order: 0, primaryRecipeId: i === n ? null : `r-${id}`,
      approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW,
    });
    if (i < n) {
      const minutes = int(r, 1, 8);
      const st: Step = { id: `s-${id}`, kind: 'READ_SOURCE', title: `Step ${id}`, estimatedMinutes: minutes, excerptRefs: ['ex1'], teacherTextRefs: [], approved: true };
      recipes.push({ id: `r-${id}`, revision: 1, projectId: 'p1', objectiveId: id, title: `R ${id}`, requiredSteps: [st], optionalSteps: [], reviewedAt: NOW, approvedRevision: 1, sourceRevisionManifest: [], modifiedAt: NOW });
    }
  }
  // DAG edges only forward in lesson order.
  let eseq = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j <= n; j++) {
      if (r() < 0.35) {
        const from = `o${i}`;
        const to = j === n ? 't' : `o${j}`;
        edges.push({ id: `e${++eseq}`, revision: 1, projectId: 'p1', fromObjectiveId: from, toObjectiveId: to, kind: 'REQUIRED', reason: 'needed', approvedFromRevision: 1, approvedToRevision: 1, approvedEdgeRevision: 1, modifiedAt: NOW });
      }
    }
  }
  return { objectives, lessons, edges, recipes, target: 't' };
}

function toInputs(g: Gen): PlannerInputs {
  return {
    objectives: new Map(g.objectives.map((o) => [o.id, o])),
    lessons: new Map(g.lessons.map((l) => [l.id, l])),
    recipes: new Map(g.recipes.map((r) => [r.id, r])),
    graph: validateGraph(g.objectives, g.lessons, g.edges),
    recipeContentHash: new Map(),
    approvedExcerptIds: new Set(['ex1']),
    approvedTeacherTextIds: new Set(),
  };
}
const baseReq = (g: Gen, budget: number): PlanningRequest => ({
  id: 'req-p', projectId: 'p1', projectRevision: 1, mode: 'MAPPED', targetObjectiveIds: ['t'],
  missedLessonIds: g.lessons.filter((l) => l.instructionState === 'TAUGHT').map((l) => l.id),
  explicitNeedObjectiveIds: [], dispositions: [], targetNoPrereqConfirmedIds: ['t'],
  budgetMinutes: budget, optionalPractice: false, locale: 'en-GB', contentHash: 'a'.repeat(64), revision: 1, modifiedAt: NOW,
});

describe('Property: seeded bounded graphs vs independent oracle', () => {
  it('1000 valid graphs: oracle clean, within budget, deterministic, shuffle-invariant hash', async () => {
    const r = rng(0xC0FFEE);
    let complete = 0;
    let partial = 0;
    let unresolved = 0;
    let empty = 0;
    for (let i = 0; i < 1000; i++) {
      const g = genGraph(r);
      const budget = int(r, 5, 40);
      const inp = toInputs(g);
      if (!inp.graph.ok) throw new Error(`generated graph invalid: ${JSON.stringify(inp.graph.issues)}`);
      const plan = await computePlan(baseReq(g, budget), inp);
      expect(oracleValidatePlan(plan, inp.recipes)).toEqual([]);
      expect(plan.scheduledMinutes).toBeLessThanOrEqual(budget);
      expect(plan.stepCount).toBeLessThanOrEqual(500);
      // Determinism: recompute identical.
      const again = await computePlan(baseReq(g, budget), inp);
      expect(again.semanticHash).toBe(plan.semanticHash);
      if (i % 2 === 0) { // 500 shuffle/fingerprint comparisons over 1000 graphs
        // Shuffled input collections -> same semantic hash.
        const shuffled: PlannerInputs = {
          ...inp,
          objectives: new Map([...inp.objectives].reverse()),
          lessons: new Map([...inp.lessons].reverse()),
          recipes: new Map([...inp.recipes].reverse()),
          graph: validateGraph([...g.objectives].reverse(), [...g.lessons].reverse(), [...g.edges].reverse()),
        };
        const p2 = await computePlan(baseReq(g, budget), shuffled);
        expect(p2.semanticHash).toBe(plan.semanticHash);
      }
      if (plan.outcome === 'COMPLETE') complete++;
      else if (plan.outcome === 'PARTIAL') partial++;
      else if (plan.outcome === 'UNRESOLVED') unresolved++;
      else if (plan.outcome === 'COMPLETE_EMPTY') empty++;
    }
    // Record actual distribution (not a pass criterion beyond exercising outcomes).
    console.info(`property graphs: COMPLETE=${complete} PARTIAL=${partial} UNRESOLVED=${unresolved} COMPLETE_EMPTY=${empty} total=1000`);
    expect(complete + partial + unresolved + empty).toBe(1000);
  }, 300_000);

  it('500 rational normalization/equality cases', () => {
    const r = rng(0x5EED);
    for (let i = 0; i < 500; i++) {
      const n = int(r, -1000, 1000);
      const d = int(r, 1, 1000);
      const norm = normalizeRational(BigInt(n), BigInt(d));
      expect(norm.d > 0n).toBe(true);
      expect(rationalsEqual({ n: BigInt(n), d: BigInt(d) }, norm)).toBe(true);
      // Cross-multiplied equality preserved under scaling.
      const k = int(r, 1, 12);
      expect(rationalsEqual({ n: BigInt(n * k), d: BigInt(d * k) }, norm)).toBe(true);
      // Parser agrees with constructor for canonical forms.
      const parsed = parseExactNumeric(`${norm.n}/${norm.d}`);
      expect(parsed.ok).toBe(true);
    }
  });

  it('500 invalid mutations still terminate with oracle-clean or INVALID outcome', async () => {
    const r = rng(0xBAD5EED);
    for (let i = 0; i < 500; i++) {
      const g = genGraph(r);
      // Mutate: random budget incl. invalid range, random edge reversal.
      const budget = int(r, 0, 95);
      const edges = g.edges.map((e) => (r() < 0.3 ? { ...e, fromObjectiveId: e.toObjectiveId, toObjectiveId: e.fromObjectiveId } : e));
      const inp: PlannerInputs = { ...toInputs(g), graph: validateGraph(g.objectives, g.lessons, edges) };
      const plan = await computePlan(baseReq(g, budget), inp);
      if (plan.outcome === 'INVALID') {
        expect(plan.scheduledRequired).toHaveLength(0);
      } else {
        expect(oracleValidatePlan(plan, inp.recipes)).toEqual([]);
      }
    }
  }, 300_000);
  it('200 schema mutations of a valid planning request are rejected', () => {
    const r = rng(0x5CEA);
    const g = genGraph(r);
    const valid = baseReq(g, 20);
    expect(validatePlanningRequest(valid).ok).toBe(true);
    const mutations: Array<(o: Record<string, unknown>) => void> = [
      (o) => { o['budgetMinutes'] = -1; },
      (o) => { o['mode'] = 'BOGUS'; },
      (o) => { o['targetObjectiveIds'] = 't'; },
      (o) => { o['unexpectedKey'] = 1; },
      (o) => { delete o['id']; },
      (o) => { o['dispositions'] = [{ objectiveId: 'a' }]; },
      (o) => { o['locale'] = 42; },
      (o) => { o['revision'] = 'one'; },
    ];
    for (let i = 0; i < 200; i++) {
      const copy = structuredClone(valid) as unknown as Record<string, unknown>;
      mutations[i % mutations.length]!(copy);
      expect(validatePlanningRequest(copy).ok).toBe(false);
    }
  });

  it('100 import fuzz mutations of a valid result file never verify', async () => {
    const r = rng(0xF022);
    const pack = await buildFourFormatPack();
    const result = await buildResult(pack, progressEntries(pack, initialPupilState(pack)), APP_VERSION, 'result_fuzz_1');
    const validJson = JSON.stringify(result);
    expect((await parseAndVerifyResult(validJson)).ok).toBe(true);
    for (let i = 0; i < 100; i++) {
      let mutated = validJson;
      const at = int(r, 0, validJson.length - 1);
      const ch = String.fromCharCode(33 + int(r, 0, 90));
      mutated = mutated.slice(0, at) + (mutated[at] === ch ? 'X' : ch) + mutated.slice(at + 1);
      if (i % 10 === 9) mutated = mutated.slice(0, Math.max(1, at)); // truncation
      const parsed = await parseAndVerifyResult(mutated);
      expect(parsed.ok).toBe(false);
    }
  }, 120_000);

});
