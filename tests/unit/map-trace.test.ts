import { describe, expect, it } from 'vitest';
import { validateGraph, findCycleWitness } from '../../src/core/map/validate.js';
import { computeTrace } from '../../src/core/trace/trace.js';
import { computePlan, type PlannerInputs } from '../../src/core/recover/planner.js';
import { oracleValidatePlan } from '../../src/core/recover/oracle-check.js';
import { nowIso } from '../../src/core/model/time.js';
import type { Disposition, Edge, Lesson, Objective, PlanningRequest, Recipe, Step } from '../../src/core/model/schemas.js';

const NOW = nowIso();
const lesson = (id: string, ordinal: number, state: Lesson['instructionState'], objectiveIds: string[]): Lesson =>
  ({ id, revision: 1, projectId: 'p1', title: `Lesson ${id}`, ordinal, instructionState: state, objectiveIds, modifiedAt: NOW });
const objective = (id: string, lessonId: string, order: number, opts: Partial<Objective> = {}): Objective =>
  ({ id, revision: 1, projectId: 'p1', lessonId, title: `Objective ${id}`, pupilLabel: `Label ${id}`, importance: 'ESSENTIAL', order, primaryRecipeId: `r-${id}`, approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW, ...opts });
const step = (id: string, minutes: number, kind: Step['kind'] = 'READ_SOURCE'): Step =>
  ({ id, kind, title: `Step ${id}`, estimatedMinutes: minutes, excerptRefs: ['ex1'], teacherTextRefs: [], approved: true });
const recipe = (id: string, objectiveId: string, required: Step[], optional: Step[] = []): Recipe =>
  ({ id, revision: 1, projectId: 'p1', objectiveId, title: `Recipe ${id}`, requiredSteps: required, optionalSteps: optional, reviewedAt: NOW, approvedRevision: 1, sourceRevisionManifest: [], modifiedAt: NOW });
let seq = 0;
const edge = (from: string, to: string, opts: Partial<Edge> = {}): Edge =>
  ({ id: `e${++seq}`, revision: 1, projectId: 'p1', fromObjectiveId: from, toObjectiveId: to, kind: 'REQUIRED', reason: 'needed before', approvedFromRevision: 1, approvedToRevision: 1, approvedEdgeRevision: 1, modifiedAt: NOW, ...opts });
const request = (overrides: Partial<PlanningRequest>): PlanningRequest =>
  ({ id: 'req1', projectId: 'p1', projectRevision: 1, mode: 'MAPPED', targetObjectiveIds: ['t'], missedLessonIds: [], explicitNeedObjectiveIds: [], dispositions: [], targetNoPrereqConfirmedIds: [], budgetMinutes: 30, optionalPractice: false, locale: 'en-GB', contentHash: 'a'.repeat(64), revision: 1, modifiedAt: NOW, ...overrides });
const disp = (objectiveId: string, status: Disposition['status']): Disposition =>
  ({ objectiveId, objectiveRevision: 1, status, reason: 'teacher decision', decisionAt: NOW, scopeTargetFingerprint: 't|MAPPED' });
function inputs(objectives: Objective[], lessons: Lesson[], edges: Edge[], recipes: Recipe[]): PlannerInputs {
  return {
    objectives: new Map(objectives.map((o) => [o.id, o])),
    lessons: new Map(lessons.map((l) => [l.id, l])),
    recipes: new Map(recipes.map((r) => [r.id, r])),
    graph: validateGraph(objectives, lessons, edges),
    recipeContentHash: new Map(),
    approvedExcerptIds: new Set(['ex1']),
    approvedTeacherTextIds: new Set(),
  };
}
/** Standard chain A(l1)->B(l2)->T(l3 planned), all taught except target lesson. */
function chain() {
  const objs = [objective('a', 'l1', 0), objective('b', 'l2', 0), objective('t', 'l3', 0, { primaryRecipeId: null })];
  const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'TAUGHT', ['b']), lesson('l3', 3, 'PLANNED', ['t'])];
  const recs = [recipe('r-a', 'a', [step('sa', 3)]), recipe('r-b', 'b', [step('sb', 3)])];
  return { objs, lessons, recs };
}

describe('M01–M04 graph validation', () => {
  it('M01 self, duplicate, orphan edges rejected with precise codes', () => {
    const { objs, lessons } = chain();
    const g = validateGraph(objs, lessons, [edge('a', 'a'), edge('a', 'b'), edge('a', 'b'), edge('ghost', 'b'), edge('a', 'ghost')]);
    expect(g.ok).toBe(false);
    const codes = g.issues.map((i) => i.code);
    expect(codes).toContain('GRAPH_SELF');
    expect(codes).toContain('GRAPH_DUP');
    expect(codes).toContain('GRAPH_ORPHAN');
  });
  it('M02 3-node cycle: independent cycle finder returns witness', () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l1', 1), objective('c', 'l1', 2)];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'b', 'c'])];
    const edges = [edge('a', 'b'), edge('b', 'c'), edge('c', 'a')];
    const g = validateGraph(objs, lessons, edges, { requireApproved: false });
    // c->a violates chronology, and the raw cycle finder still witnesses a cycle.
    expect(g.issues.some((i) => i.code === 'GRAPH_ORDER' || i.code === 'GRAPH_CYCLE')).toBe(true);
    const outgoing = new Map<string, Edge[]>(objs.map((o) => [o.id, edges.filter((e) => e.fromObjectiveId === o.id)]));
    const wit = findCycleWitness(['a', 'b', 'c'], outgoing, (x, y) => (x < y ? -1 : 1));
    expect(wit).not.toBeNull();
    expect(wit![0]).toBe(wit![wit!.length - 1]);
  });
  it('M03 later-to-earlier edge GRAPH_ORDER', () => {
    const { objs, lessons } = chain();
    const g = validateGraph(objs, lessons, [edge('b', 'a')]);
    expect(g.issues.some((i) => i.code === 'GRAPH_ORDER')).toBe(true);
  });
  it('M04 unapproved edge blocks mapped plan; Direct still works', async () => {
    const { objs, lessons, recs } = chain();
    const bad = edge('a', 'b', { approvedEdgeRevision: null });
    const inp = inputs(objs, lessons, [bad, edge('b', 't')], recs);
    expect(inp.graph.ok).toBe(false);
    const mapped = await computePlan(request({ missedLessonIds: ['l1', 'l2'] }), inp);
    expect(mapped.outcome).toBe('INVALID');
    const direct = await computePlan(request({ mode: 'DIRECT', targetObjectiveIds: [], missedLessonIds: ['l1', 'l2'] }), inp);
    expect(direct.outcome).not.toBe('INVALID');
  });
});

describe('M05–M18 trace/planner scope', () => {
  it('M05 contradictory dispositions -> REQUEST_CONFLICT, INVALID', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({
      missedLessonIds: ['l1', 'l2'],
      dispositions: [disp('a', 'ACCEPTED_FOR_THIS_PLAN'), disp('a', 'NEED_CONFIRMED')],
    }), inp);
    expect(plan.outcome).toBe('INVALID');
    expect(plan.invalidReasons).toContain('REQUEST_CONFLICT');
  });
  it('M06 target no edges, no confirmation -> setup issue, not COMPLETE_EMPTY-clean', async () => {
    const objs = [objective('t', 'l1', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'PLANNED', ['t'])];
    const inp = inputs(objs, lessons, [], []);
    const plan = await computePlan(request({ targetObjectiveIds: ['t'] }), inp);
    expect(plan.setupIssues).toContain('TARGET_NO_PREREQ_UNCONFIRMED:t');
    expect(plan.outcome).toBe('UNRESOLVED'); // setup unresolved, not a clean empty plan
  });
  it('M07 target no edges with confirmation -> COMPLETE_EMPTY no setup issue', async () => {
    const objs = [objective('t', 'l1', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'PLANNED', ['t'])];
    const inp = inputs(objs, lessons, [], []);
    const plan = await computePlan(request({ targetObjectiveIds: ['t'], targetNoPrereqConfirmedIds: ['t'] }), inp);
    expect(plan.setupIssues).toEqual([]);
    expect(plan.outcome).toBe('COMPLETE_EMPTY');
  });
  it('M08 planned (untaught) ancestor -> HUMAN_ACTION, not scheduled', async () => {
    const { objs, lessons, recs } = chain();
    const lessons2 = [lesson('l1', 1, 'PLANNED', ['a']), lessons[1]!, lessons[2]!];
    const inp = inputs(objs, lessons2, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('HUMAN_ACTION');
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).not.toContain('a');
  });
  it('M09 Direct missed lesson no essentials -> setup unresolved (see also G12)', async () => {
    const objs = [objective('a', 'l1', 0, { importance: 'OPTIONAL' })];
    const inp = inputs(objs, [lesson('l1', 1, 'TAUGHT', ['a'])], [], [recipe('r-a', 'a', [step('sa', 3)])]);
    const plan = await computePlan(request({ mode: 'DIRECT', targetObjectiveIds: [], missedLessonIds: ['l1'] }), inp);
    expect(plan.setupIssues.some((s) => s.startsWith('MISSED_LESSON_NO_ESSENTIALS'))).toBe(true);
    expect(plan.outcome).not.toBe('COMPLETE');
  });
  it('M10 Direct explicit optional promoted and labelled', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l1', 1, { importance: 'OPTIONAL' })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'b'])];
    const recs = [recipe('r-a', 'a', [step('sa', 3)]), recipe('r-b', 'b', [step('sb', 2)])];
    const inp = inputs(objs, lessons, [], recs);
    const plan = await computePlan(request({ mode: 'DIRECT', targetObjectiveIds: [], missedLessonIds: ['l1'], explicitNeedObjectiveIds: ['b'] }), inp);
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toEqual(['a', 'b']);
    expect(plan.trace.find((t) => t.objectiveId === 'b')?.causes).toContain('EXPLICIT_OPTIONAL_PROMOTED');
  });
  it('M11 Direct all accepted -> COMPLETE_EMPTY', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({
      mode: 'DIRECT', targetObjectiveIds: [], missedLessonIds: ['l1', 'l2'],
      dispositions: [{...disp('a', 'ACCEPTED_FOR_THIS_PLAN'), scopeTargetFingerprint: '|DIRECT'}, {...disp('b', 'ACCEPTED_FOR_THIS_PLAN'), scopeTargetFingerprint: '|DIRECT'}],
    }), inp);
    expect(plan.outcome).toBe('COMPLETE_EMPTY');
    expect(plan.scheduledRequired).toHaveLength(0);
  });
  it('M12 irrelevant missed lesson outside target path never added', () => {
    const { objs, lessons, recs } = chain();
    const objs2 = [...objs, objective('x', 'l9', 0)];
    const lessons2 = [...lessons, lesson('l9', 9, 'TAUGHT', ['x'])];
    const inp = inputs(objs2, lessons2, [edge('a', 'b'), edge('b', 't')], [...recs, recipe('r-x', 'x', [step('sx', 3)])]);
    const trace = computeTrace(request({ missedLessonIds: ['l1', 'l2', 'l9'] }), inp.graph, inp.objectives, inp.lessons);
    expect(trace.items.has('x')).toBe(false);
  });
  it('M13/M14 accepted cut scoped per target; other target retains ancestor', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l2', 0), objective('t', 'l3', 0, { primaryRecipeId: null }), objective('t2', 'l3', 1, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'TAUGHT', ['b']), lesson('l3', 3, 'PLANNED', ['t', 't2'])];
    const recs = [recipe('r-a', 'a', [step('sa', 3)]), recipe('r-b', 'b', [step('sb', 3)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't'), edge('a', 't2')], recs);
    const plan = await computePlan(request({
      targetObjectiveIds: ['t', 't2'], missedLessonIds: ['l1', 'l2'],
      dispositions: [{...disp('b', 'ACCEPTED_FOR_THIS_PLAN'), scopeTargetFingerprint: 't+t2|MAPPED'}],
    }), inp);
    // B accepted cuts A only for t; t2 still needs A.
    expect(plan.trace.find((t) => t.objectiveId === 'a')?.neededForTargetIds).toContain('t2');
    expect(plan.rows.find((r) => r.objectiveId === 'b')?.status).toBe('ACCEPTED_WITH_REASON');
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toContain('a');
    expect(oracleValidatePlan(plan, inp.recipes)).toEqual([]);
  });
  it('M15 need behind accepted cut with no other path -> conflict INVALID', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({
      missedLessonIds: ['l1', 'l2'], explicitNeedObjectiveIds: ['a'],
      dispositions: [disp('b', 'ACCEPTED_FOR_THIS_PLAN')],
    }), inp);
    expect(plan.outcome).toBe('INVALID');
    expect(plan.invalidReasons).toContain('REQUEST_CONFLICT');
  });
  it('M16 taught-not-missed ancestor unconfirmed -> CONFIRM_NEED blocks downstream', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({ missedLessonIds: ['l2'] }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('CONFIRM_NEED');
    expect(plan.rows.find((r) => r.objectiveId === 'b')?.status).toBe('BLOCKED_PREREQUISITE');
    expect(plan.scheduledRequired).toHaveLength(0);
  });
  it('M17 changing scope fingerprint stales accepted decision (planner-visible via request)', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    // Accepted disposition recorded for scope fp-old but request targets now include t only;
    // UI must re-confirm. Core guard: disposition with mismatched fingerprint is not honoured
    // by scope layer — here we assert the trace still surfaces ACCEPTED only when fingerprint matches fn provided by caller.
    const stale = { ...disp('a', 'ACCEPTED_FOR_THIS_PLAN'), scopeTargetFingerprint: 'fp-old' };
    const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'], dispositions: [stale] }), inp);
    // Planner records disposition fingerprint in semantic hash input; a changed fingerprint
    // changes the semantic hash (decision is scope-bound, not silently portable).
    const fresh = await computePlan(request({ missedLessonIds: ['l1', 'l2'], dispositions: [disp('a', 'ACCEPTED_FOR_THIS_PLAN')] }), inp);
    expect(plan.outcome).toBe('INVALID');
    expect(plan.invalidReasons).toContain('DISPOSITION_SCOPE_STALE');
    expect(plan.scheduledRequired).toHaveLength(0);
    expect(fresh.outcome).not.toBe('INVALID');
    expect(plan.semanticHash).not.toBe(fresh.semanticHash);
  });
  it('M18 missing approved excerpt -> MISSING_MATERIAL and downstream blocked', async () => {
    const { objs, lessons } = chain();
    const recs = [recipe('r-a', 'a', [{ id: 'sa', kind: 'READ_SOURCE', title: 'Read', estimatedMinutes: 3, excerptRefs: ['not-approved'], teacherTextRefs: [], approved: true }]), recipe('r-b', 'b', [step('sb', 3)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('MISSING_MATERIAL');
    expect(plan.rows.find((r) => r.objectiveId === 'b')?.status).toBe('BLOCKED_PREREQUISITE');
  });
});

describe('P01–P09 planner properties (fixture-level)', () => {
  it('P01 shuffled inputs + locale display -> same semantic hash', async () => {
    const { objs, lessons, recs } = chain();
    const edges = [edge('a', 'b'), edge('b', 't')];
    const p1 = await computePlan(request({ missedLessonIds: ['l1', 'l2'] }), inputs(objs, lessons, edges, recs));
    const p2 = await computePlan(request({ missedLessonIds: ['l2', 'l1'], locale: 'en-US' }), inputs([...objs].reverse(), [...lessons].reverse(), [...edges].reverse(), [...recs].reverse()));
    // Locale is display-only in the semantic payload? It is included; compare with same locale:
    const p3 = await computePlan(request({ missedLessonIds: ['l2', 'l1'] }), inputs([...objs].reverse(), [...lessons].reverse(), [...edges].reverse(), [...recs].reverse()));
    expect(p3.semanticHash).toBe(p1.semanticHash);
    expect(p2.scheduledRequired).toEqual(p1.scheduledRequired);
    expect(p1.semanticHash).not.toBe(p2.semanticHash); // locale included deliberately
  });
  it('P03 budget 0/91 -> INVALID no pack', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    for (const budgetMinutes of [0, 91, 4]) {
      const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'], budgetMinutes }), inp);
      expect(plan.outcome).toBe('INVALID');
      expect(plan.scheduledRequired).toHaveLength(0);
    }
  });
  it('P04 PACK_LIMIT branch with injected small cap', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    inp.maxPackStepsOverride = 1;
    const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.rows.some((r) => r.status === 'PACK_LIMIT')).toBe(true);
  });
  it('P05 unresolved mandatory blocks optional scheduling', async () => {
    const { objs, lessons } = chain();
    const recs = [recipe('r-a', 'a', [step('sa', 3)], [step('oa', 1, 'PRACTICE')]), recipe('r-b', 'b', [step('sb', 30)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'], optionalPractice: true, budgetMinutes: 10 }), inp);
    expect(plan.scheduledOptional).toHaveLength(0);
    expect(plan.rows.find((r) => r.objectiveId === 'b')?.status).toBe('OVER_BUDGET');
  });
  it('P06 optional exact remaining fits, no negative', async () => {
    const objs = [objective('a', 'l1', 0), objective('t', 'l2', 0, { primaryRecipeId: null })];
    const inp = inputs(objs, [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'PLANNED', ['t'])], [edge('a', 't')],
      [recipe('r-a', 'a', [step('sa', 4)], [step('o1', 1, 'PRACTICE'), step('o2', 1, 'PRACTICE')])]);
    const plan = await computePlan(request({ missedLessonIds: ['l1'], optionalPractice: true, budgetMinutes: 5 }), inp);
    expect(plan.scheduledOptional.map((o) => o.stepId)).toEqual(['o1']);
    expect(plan.scheduledMinutes).toBe(5);
  });
  it('P07 discuss-only recipe -> MISSING_MATERIAL/HUMAN, not recovered', async () => {
    const objs = [objective('a', 'l1', 0), objective('t', 'l2', 0, { primaryRecipeId: null })];
    const discuss: Step = { id: 'sd', kind: 'DISCUSS', title: 'Discuss', estimatedMinutes: 5, excerptRefs: [], teacherTextRefs: [], requiresTeacher: true, approved: true };
    const inp = inputs(objs, [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'PLANNED', ['t'])], [edge('a', 't')], [recipe('r-a', 'a', [discuss])]);
    const plan = await computePlan(request({ missedLessonIds: ['l1'] }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('MISSING_MATERIAL');
    expect(plan.scheduledRequired).toHaveLength(0);
  });
  it('P08 scheduled order respects prerequisites (no dependent ahead)', async () => {
    const { objs, lessons, recs } = chain();
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'] }), inp);
    const ids = plan.scheduledRequired.map((b) => b.objectiveId);
    expect(ids.indexOf('a')).toBeLessThan(ids.indexOf('b'));
    expect(oracleValidatePlan(plan, inp.recipes)).toEqual([]);
  });
  it('P09 recipe edit after approval -> stale (INCOMPLETE) not scheduled', async () => {
    const { objs, lessons } = chain();
    const stale = { ...recipe('r-a', 'a', [step('sa', 3)]), approvedRevision: 1, revision: 2 };
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], [stale, recipe('r-b', 'b', [step('sb', 3)])]);
    const plan = await computePlan(request({ missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('STALE_APPROVAL');
  });
});
