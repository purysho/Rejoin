import { describe, expect, it } from 'vitest';
import { computePlan, recipeState, type PlannerInputs } from '../../src/core/recover/planner.js';
import { oracleValidatePlan } from '../../src/core/recover/oracle-check.js';
import { validateGraph } from '../../src/core/map/validate.js';
import { nowIso } from '../../src/core/model/time.js';
import type { Edge, Lesson, Objective, PlanningRequest, Recipe, Step } from '../../src/core/model/schemas.js';

const NOW = nowIso();

function lesson(id: string, ordinal: number, state: Lesson['instructionState'], objectiveIds: string[]): Lesson {
  return { id, revision: 1, projectId: 'p1', title: `Lesson ${id}`, ordinal, instructionState: state, objectiveIds, modifiedAt: NOW };
}
function objective(id: string, lessonId: string, order: number, opts: Partial<Objective> = {}): Objective {
  return {
    id, revision: 1, projectId: 'p1', lessonId, title: `Objective ${id}`, pupilLabel: `Label ${id}`,
    importance: 'ESSENTIAL', order, primaryRecipeId: `r-${id}`, approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW, ...opts,
  };
}
function step(id: string, minutes: number, kind: Step['kind'] = 'READ_SOURCE'): Step {
  return { id, kind, title: `Step ${id}`, estimatedMinutes: minutes, excerptRefs: ['ex1'], teacherTextRefs: [], approved: true };
}
function recipe(id: string, objectiveId: string, required: Step[], optional: Step[] = []): Recipe {
  return {
    id, revision: 1, projectId: 'p1', objectiveId, title: `Recipe ${id}`, requiredSteps: required, optionalSteps: optional,
    reviewedAt: NOW, approvedRevision: 1, sourceRevisionManifest: [], modifiedAt: NOW,
  };
}
let edgeSeq = 0;
function edge(from: string, to: string): Edge {
  edgeSeq += 1;
  return {
    id: `e${edgeSeq}`, revision: 1, projectId: 'p1', fromObjectiveId: from, toObjectiveId: to, kind: 'REQUIRED',
    reason: 'needed before', approvedFromRevision: 1, approvedToRevision: 1, approvedEdgeRevision: 1, modifiedAt: NOW,
  };
}
function request(overrides: Partial<PlanningRequest>): PlanningRequest {
  return {
    id: 'req1', projectId: 'p1', projectRevision: 1, mode: 'MAPPED', targetObjectiveIds: ['t'], missedLessonIds: [],
    explicitNeedObjectiveIds: [], dispositions: [], targetNoPrereqConfirmedIds: [], budgetMinutes: 15,
    optionalPractice: false, locale: 'en-GB', contentHash: 'a'.repeat(64), revision: 1, modifiedAt: NOW, ...overrides,
  };
}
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
const disp = (objectiveId: string, status: 'ACCEPTED_FOR_THIS_PLAN' | 'NEED_CONFIRMED' | 'DEFER_TO_HUMAN') => ({
  objectiveId, objectiveRevision: 1, status, reason: 'teacher decision', decisionAt: NOW, scopeTargetFingerprint: 't|MAPPED',
});

describe('G01–G12 budget fixtures', () => {
  it('G01 chain A(3)->B(4)->T budget7 COMPLETE', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l2', 0), objective('t', 'l3', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'TAUGHT', ['b']), lesson('l3', 3, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 3)]), recipe('r-b', 'b', [step('sb', 4)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 7, missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.outcome).toBe('COMPLETE');
    expect(plan.scheduledMinutes).toBe(7);
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toEqual(['a', 'b']);
    expect(oracleValidatePlan(plan, inp.recipes)).toEqual([]);
  });

  it('G02 chain budget6: A only, B OVER_BUDGET PARTIAL', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l2', 0), objective('t', 'l3', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'TAUGHT', ['b']), lesson('l3', 3, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 3)]), recipe('r-b', 'b', [step('sb', 4)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 6, missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.outcome).toBe('PARTIAL');
    expect(plan.rows.find((r) => r.objectiveId === 'b')?.status).toBe('OVER_BUDGET');
    expect(plan.rows.find((r) => r.objectiveId === 'b')?.remainingAtDecision).toBe(3);
  });

  it('G03 diamond budget9 all once', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l2', 0), objective('c', 'l2', 1), objective('t', 'l3', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'TAUGHT', ['b', 'c']), lesson('l3', 3, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 3)]), recipe('r-b', 'b', [step('sb', 4)]), recipe('r-c', 'c', [step('sc', 2)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('a', 'c'), edge('b', 't'), edge('c', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 9, missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.outcome).toBe('COMPLETE');
    expect(plan.scheduledMinutes).toBe(9);
    expect(plan.scheduledRequired.filter((b) => b.objectiveId === 'a')).toHaveLength(1);
  });

  it('G04 A(8) overflow then B(3) scheduled budget5 PARTIAL', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l1', 1), objective('t', 'l2', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'b']), lesson('l2', 2, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 8)]), recipe('r-b', 'b', [step('sb', 3)])];
    const inp = inputs(objs, lessons, [edge('a', 't'), edge('b', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 5, missedLessonIds: ['l1'] }), inp);
    expect(plan.outcome).toBe('PARTIAL');
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('OVER_BUDGET');
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toEqual(['b']);
  });

  it('G05 A overflow blocks B, C scheduled', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l2', 0), objective('c', 'l1', 1), objective('t', 'l3', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'c']), lesson('l2', 2, 'TAUGHT', ['b']), lesson('l3', 3, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 6)]), recipe('r-b', 'b', [step('sb', 2)]), recipe('r-c', 'c', [step('sc', 3)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't'), edge('c', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 5, missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('OVER_BUDGET');
    expect(plan.rows.find((r) => r.objectiveId === 'b')?.status).toBe('BLOCKED_PREREQUISITE');
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toEqual(['c']);
  });

  it('G06 A accepted cuts, B scheduled, C confirm-need', async () => {
    // Spec G06: "A ACCEPTED, B needed, C unknown" — C's lesson was taught but not missed,
    // and no disposition was recorded for C, so it stays CONFIRM_NEED.
    const objs = [objective('a', 'l1', 0), objective('b', 'l1', 1), objective('c', 'l1b', 0), objective('t', 'l2', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'b']), lesson('l1b', 1, 'TAUGHT', ['c']), lesson('l2', 2, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 6)]), recipe('r-b', 'b', [step('sb', 2)]), recipe('r-c', 'c', [step('sc', 3)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('b', 't'), edge('c', 't')], recs);
    const plan = await computePlan(request({
      budgetMinutes: 5, missedLessonIds: ['l1'],
      dispositions: [disp('a', 'ACCEPTED_FOR_THIS_PLAN')],
    }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('ACCEPTED_WITH_REASON');
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toEqual(['b']);
    expect(plan.rows.find((r) => r.objectiveId === 'c')?.status).toBe('CONFIRM_NEED');
    expect(plan.outcome).toBe('PARTIAL');
  });

  it('G07 Direct ignores A->B dependency, B scheduled', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l1', 1)];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'b'])];
    const recs = [recipe('r-a', 'a', [step('sa', 8)]), recipe('r-b', 'b', [step('sb', 3)])];
    const inp = inputs(objs, lessons, [edge('a', 'b')], recs);
    const plan = await computePlan(request({ mode: 'DIRECT', targetObjectiveIds: [], budgetMinutes: 5, missedLessonIds: ['l1'] }), inp);
    expect(plan.rows.find((r) => r.objectiveId === 'a')?.status).toBe('OVER_BUDGET');
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toEqual(['b']);
    expect(plan.outcome).toBe('PARTIAL');
  });

  it('G08 optional exact-fit: first fits, second omitted', async () => {
    const objs = [objective('a', 'l1', 0), objective('t', 'l2', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 3)], [step('o1', 1, 'PRACTICE'), step('o2', 2, 'PRACTICE')])];
    const inp = inputs(objs, lessons, [edge('a', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 5, missedLessonIds: ['l1'], optionalPractice: true }), inp);
    expect(plan.outcome).toBe('COMPLETE');
    expect(plan.scheduledOptional.map((o) => o.stepId)).toEqual(['o1']);
  });

  it('G11 two 30-min needs budget5 UNRESOLVED', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l1', 1), objective('t', 'l2', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'b']), lesson('l2', 2, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [step('sa', 30)]), recipe('r-b', 'b', [step('sb', 30)])];
    const inp = inputs(objs, lessons, [edge('a', 't'), edge('b', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 5, missedLessonIds: ['l1'] }), inp);
    expect(plan.outcome).toBe('UNRESOLVED');
    expect(plan.scheduledRequired).toHaveLength(0);
  });

  it('G12 direct missed lesson no essentials -> setup unresolved', async () => {
    const objs = [objective('a', 'l1', 0, { importance: 'OPTIONAL' })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a'])];
    const recs = [recipe('r-a', 'a', [step('sa', 3)])];
    const inp = inputs(objs, lessons, [], recs);
    const plan = await computePlan(request({ mode: 'DIRECT', targetObjectiveIds: [], budgetMinutes: 10, missedLessonIds: ['l1'] }), inp);
    expect(plan.setupIssues.some((s) => s.startsWith('MISSED_LESSON_NO_ESSENTIALS'))).toBe(true);
  });

  it('recipeState CONTACT_ONLY for DISCUSS-only', () => {
    const inp = inputs([], [], [], []);
    const r = recipe('r-x', 'x', [{ id: 's1', kind: 'DISCUSS', title: 'Talk', estimatedMinutes: 5, excerptRefs: [], teacherTextRefs: [], requiresTeacher: true, approved: true }]);
    expect(recipeState(r, inp)).toBe('CONTACT_ONLY');
  });
  it('G09 common ancestor A(4) of different targets: acceptance scoped to exact target set, changing targets stales it', async () => {
    const objs = [objective('a', 'l1', 0), objective('b', 'l1', 1), objective('t1', 'l2', 0, { primaryRecipeId: null }), objective('t2', 'l3', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a', 'b']), lesson('l2', 2, 'PLANNED', ['t1']), lesson('l3', 3, 'PLANNED', ['t2'])];
    const recs = [recipe('r-a', 'a', [step('sa', 4)]), recipe('r-b', 'b', [step('sb', 4)])];
    const inp = inputs(objs, lessons, [edge('a', 't1'), edge('a', 't2'), edge('b', 't2')], recs);
    const acc = (fp: string) => ({ objectiveId: 'a', objectiveRevision: 1, status: 'ACCEPTED_FOR_THIS_PLAN' as const, reason: 'known', decisionAt: NOW, scopeTargetFingerprint: fp });
    // Exact set [t1,t2] confirmed -> A accepted (cut), B(4) scheduled for t2.
    const both = await computePlan(request({ targetObjectiveIds: ['t1', 't2'], missedLessonIds: ['l1'], budgetMinutes: 20, dispositions: [acc('t1+t2|MAPPED')] }), inp);
    expect(both.outcome).toBe('COMPLETE');
    expect(both.rows.find((r) => r.objectiveId === 'a')?.status).toBe('ACCEPTED_WITH_REASON');
    expect(both.scheduledRequired.map((b) => b.objectiveId)).toEqual(['b']);
    // Same acceptance, targets changed to [t1] -> stale, request INVALID, nothing scheduled.
    const stale = await computePlan(request({ targetObjectiveIds: ['t1'], missedLessonIds: ['l1'], budgetMinutes: 20, dispositions: [acc('t1+t2|MAPPED')] }), inp);
    expect(stale.outcome).toBe('INVALID');
    expect(stale.invalidReasons).toContain('DISPOSITION_SCOPE_STALE');
    expect(stale.scheduledRequired).toHaveLength(0);
    // Re-confirmed for the exact new set [t1] -> honoured again.
    const reconfirmed = await computePlan(request({ targetObjectiveIds: ['t1'], missedLessonIds: ['l1'], budgetMinutes: 20, dispositions: [acc('t1|MAPPED')] }), inp);
    expect(reconfirmed.invalidReasons).not.toContain('DISPOSITION_SCOPE_STALE');
    expect(reconfirmed.rows.find((r) => r.objectiveId === 'a')?.status).toBe('ACCEPTED_WITH_REASON');
    expect(oracleValidatePlan(both, inp.recipes)).toEqual([]);
  });

  it('G10 identical step text in A and B recipes: costs 3+4 not reduced; shared A once via two paths', async () => {
    const shared = (id: string, minutes: number) => ({ ...step(id, minutes), title: 'Shared reading passage' });
    const objs = [objective('a', 'l1', 0), objective('b', 'l2', 0), objective('t', 'l3', 0, { primaryRecipeId: null })];
    const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'TAUGHT', ['b']), lesson('l3', 3, 'PLANNED', ['t'])];
    const recs = [recipe('r-a', 'a', [shared('sa', 3)]), recipe('r-b', 'b', [shared('sb', 4)])];
    const inp = inputs(objs, lessons, [edge('a', 'b'), edge('a', 't'), edge('b', 't')], recs);
    const plan = await computePlan(request({ budgetMinutes: 7, missedLessonIds: ['l1', 'l2'] }), inp);
    expect(plan.outcome).toBe('COMPLETE');
    expect(plan.scheduledMinutes).toBe(7); // 3 + 4, identical text does not deduplicate cost
    expect(plan.scheduledRequired.map((b) => b.objectiveId)).toEqual(['a', 'b']); // A once via two paths (a->b, a->t)
    const tight = await computePlan(request({ budgetMinutes: 6, missedLessonIds: ['l1', 'l2'] }), inp);
    expect(tight.scheduledMinutes).toBe(3);
    expect(tight.rows.find((r) => r.objectiveId === 'b')?.status).toBe('OVER_BUDGET');
    expect(oracleValidatePlan(plan, inp.recipes)).toEqual([]);
  });

});
