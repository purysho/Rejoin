import { computePlan, type PlannerInputs } from '../../src/core/recover/planner.js';
import { validateGraph } from '../../src/core/map/validate.js';
import { buildPack, type StudentPack } from '../../src/core/recover/pack.js';
import { nowIso } from '../../src/core/model/time.js';
import type { ApprovedExcerpt, Check, Edge, Lesson, Objective, Recipe, Step, TeacherText } from '../../src/core/model/schemas.js';

/** Shared fixture: one objective whose recipe has READ + PRACTICE + 4 check formats. */
export async function buildFourFormatPack(): Promise<StudentPack> {
  const NOW = nowIso();
  const lesson = (id: string, ordinal: number, state: Lesson['instructionState'], objectiveIds: string[]): Lesson =>
    ({ id, revision: 1, projectId: 'p-four', title: `Lesson ${id}`, ordinal, instructionState: state, objectiveIds, modifiedAt: NOW });
  const objective = (id: string, lessonId: string, order: number, opts: Partial<Objective> = {}): Objective =>
    ({ id, revision: 1, projectId: 'p-four', lessonId, title: `Objective ${id}`, pupilLabel: `Label ${id}`, importance: 'ESSENTIAL', order, primaryRecipeId: `r-${id}`, approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW, ...opts });
  const excerpt: ApprovedExcerpt = {
    id: 'ex1', revision: 1, projectId: 'p-four', sourceId: 'src1', sourceVersion: 1, sourceRawSha256: 'b'.repeat(64),
    unitId: 'u1', unitTextSha256: 'c'.repeat(64), start: 0, end: 20, excerptText: 'Notes: add first, then multiply.',
    publicSourceLabel: 'Class notes page 1', approved: true, reviewedWarningCodes: [], approvedAt: NOW, purpose: 'EXPLANATION', modifiedAt: NOW,
  };
  const teacherText: TeacherText = {
    id: 'tt1', revision: 1, projectId: 'p-four', text: 'Teacher tip: brackets change the order.', purpose: 'EXPLANATION',
    relatedExcerptIds: [], attribution: 'Teacher explanation', approvalLabel: 'Teacher explanation',
    approved: true, approvedAt: NOW, modifiedAt: NOW,
  };
  const checks: Check[] = [
    {
      id: 'ck-sc', revision: 1, projectId: 'p-four', objectiveId: 'a', prompt: 'Which comes first?',
      type: 'SINGLE_CHOICE', options: [{ id: 'o1', label: 'Add' }, { id: 'o2', label: 'Multiply' }],
      correctOptionId: 'o2', hint: 'Brackets first.', feedback: 'Not yet.', allowReveal: true, approvedRevision: 1, modifiedAt: NOW,
    },
    {
      id: 'ck-ord', revision: 1, projectId: 'p-four', objectiveId: 'a', prompt: 'Put the steps in order.',
      type: 'ORDER_SEQUENCE', items: [{ id: 'i1', label: 'Read' }, { id: 'i2', label: 'Solve' }, { id: 'i3', label: 'Check' }],
      expectedOrder: ['i2', 'i1', 'i3'], hint: 'Solve before checking.', allowReveal: true, approvedRevision: 1, modifiedAt: NOW,
    },
    {
      id: 'ck-num', revision: 1, projectId: 'p-four', objectiveId: 'a', prompt: 'What is 2 + 3 × 4?',
      type: 'EXACT_NUMERIC', expectedRational: { n: '14', d: '1' }, hint: 'Multiply first.', feedback: 'Try again.', allowReveal: true, approvedRevision: 1, modifiedAt: NOW,
    },
    {
      id: 'ck-hum', revision: 1, projectId: 'p-four', objectiveId: 'a', prompt: 'Explain your method to your teacher.',
      type: 'HUMAN_CHECK', allowReveal: false, approvedRevision: 1, modifiedAt: NOW,
    },
  ];
  const step = (id: string, kind: Step['kind'], extra: Partial<Step> = {}): Step =>
    ({ id, kind, title: `Step ${id}`, estimatedMinutes: 2, excerptRefs: [], teacherTextRefs: [], approved: true, ...extra });
  const rec: Recipe = {
    id: 'r-a', revision: 1, projectId: 'p-four', objectiveId: 'a', title: 'Block a',
    requiredSteps: [
      step('s-read', 'READ_SOURCE', { excerptRefs: ['ex1'] }),
      step('s-tt', 'READ_TEACHER', { teacherTextRefs: ['tt1'] }),
      step('s-sc', 'CHECK', { checkId: 'ck-sc' }),
      step('s-ord', 'CHECK', { checkId: 'ck-ord' }),
      step('s-num', 'CHECK', { checkId: 'ck-num' }),
      step('s-hum', 'CHECK', { checkId: 'ck-hum' }),
    ],
    optionalSteps: [], reviewedAt: NOW, approvedRevision: 1, sourceRevisionManifest: [], modifiedAt: NOW,
  };
  const edge = (from: string, to: string): Edge =>
    ({ id: `e-${from}-${to}`, revision: 1, projectId: 'p-four', fromObjectiveId: from, toObjectiveId: to, kind: 'REQUIRED', reason: 'needed', approvedFromRevision: 1, approvedToRevision: 1, approvedEdgeRevision: 1, modifiedAt: NOW });
  const objs = [objective('a', 'l1', 0), objective('t', 'l2', 0, { primaryRecipeId: null })];
  const lessons = [lesson('l1', 1, 'TAUGHT', ['a']), lesson('l2', 2, 'PLANNED', ['t'])];
  const inp: PlannerInputs = {
    objectives: new Map(objs.map((o) => [o.id, o])),
    lessons: new Map(lessons.map((l) => [l.id, l])),
    recipes: new Map([[rec.id, rec]]),
    graph: validateGraph(objs, lessons, [edge('a', 't')]),
    recipeContentHash: new Map(),
    approvedExcerptIds: new Set(['ex1']),
    approvedTeacherTextIds: new Set(['tt1']),
  };
  const plan = await computePlan({
    id: 'req-four', projectId: 'p-four', projectRevision: 1, mode: 'MAPPED', targetObjectiveIds: ['t'],
    missedLessonIds: ['l1'], explicitNeedObjectiveIds: [], dispositions: [], targetNoPrereqConfirmedIds: [],
    budgetMinutes: 30, optionalPractice: false, locale: 'en-GB', contentHash: 'a'.repeat(64), revision: 1, modifiedAt: NOW,
  }, inp);
  if (plan.outcome !== 'COMPLETE') throw new Error(`four-format fixture plan not COMPLETE: ${plan.outcome} ${plan.invalidReasons.join(',')} ${plan.setupIssues.join(';')}`);
  const { pack } = await buildPack({
    plan, title: 'Four-format practice', locale: 'en-GB',
    excerpts: new Map([[excerpt.id, excerpt]]),
    teacherTexts: new Map([[teacherText.id, teacherText]]),
    checks: new Map(checks.map((c) => [c.id, c])),
    optionalStepsById: new Map(), includeToken: true, exportKind: 'PACK',
    packIdOverride: 'pack_four1', createdAtOverride: NOW,
  });
  return pack;
}
