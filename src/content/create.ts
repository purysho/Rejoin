import { newId } from '../core/model/ids.js';
import { nowIso } from '../core/model/time.js';
import { validateCheck, validateLesson, validateObjective, validateRecipe, type Check, type Lesson, type Objective, type Recipe, type Step } from '../core/model/schemas.js';
import { parseExactNumeric, rationalToStrings } from '../core/verify/rational.js';

export type NewCheckInput =
  | { type: 'SINGLE_CHOICE'; prompt: string; options: { label: string; feedback?: string }[]; correctIndex: number; hint?: string | undefined; feedback?: string | undefined; allowReveal: boolean }
  | { type: 'ORDER_SEQUENCE'; prompt: string; items: string[]; expectedOrderLabels: string[]; hint?: string | undefined; feedback?: string | undefined; allowReveal: boolean }
  | { type: 'EXACT_NUMERIC'; prompt: string; expectedText: string; hint?: string | undefined; feedback?: string | undefined; allowReveal: boolean }
  | { type: 'HUMAN_CHECK'; prompt: string };

function mustOk(v: { ok: true } | { ok: false; issues: string[] }, ctx: string): void {
  if (!v.ok) throw new Error(`${ctx}: ${v.issues.join('; ')}`);
}

export function makeLesson(projectId: string, title: string, ordinal: number, instructionState: Lesson['instructionState'] = 'DRAFT'): Lesson {
  const lesson: Lesson = {
    id: `${projectId}-l-${newId().slice(0, 8)}`, revision: 1, projectId,
    title: title.trim(), ordinal, instructionState, objectiveIds: [], modifiedAt: nowIso(),
  };
  mustOk(validateLesson(lesson), 'Lesson');
  return lesson;
}

export function makeObjective(projectId: string, lessonId: string, input: { title: string; pupilLabel: string; importance: Objective['importance']; order: number }): Objective {
  const objective: Objective = {
    id: `${projectId}-o-${newId().slice(0, 8)}`, revision: 1, projectId, lessonId,
    title: input.title.trim(), pupilLabel: input.pupilLabel.trim(), importance: input.importance,
    order: input.order, primaryRecipeId: null, approvedRevision: null, approvedAt: null, modifiedAt: nowIso(),
  };
  mustOk(validateObjective(objective), 'Objective');
  return objective;
}

export function makeCheck(projectId: string, objectiveId: string, input: NewCheckInput): Check {
  const base = {
    id: `${projectId}-ck-${newId().slice(0, 8)}`, revision: 1, projectId, objectiveId,
    prompt: input.prompt.trim(), allowReveal: input.type === 'HUMAN_CHECK' ? false : input.allowReveal,
    approvedRevision: null, modifiedAt: nowIso(),
  };
  let check: Check;
  if (input.type === 'SINGLE_CHOICE') {
    const options = input.options.map((o, i) => ({ id: `opt${i + 1}`, label: o.label.trim(), ...(o.feedback?.trim() ? { feedback: o.feedback.trim() } : {}) }));
    check = { ...base, type: 'SINGLE_CHOICE', options, correctOptionId: options[input.correctIndex]?.id ?? '', ...(input.hint?.trim() ? { hint: input.hint.trim() } : {}), ...(input.feedback?.trim() ? { feedback: input.feedback.trim() } : {}) };
  } else if (input.type === 'ORDER_SEQUENCE') {
    const items = input.items.map((label, i) => ({ id: `item${i + 1}`, label: label.trim() }));
    const byLabel = new Map(items.map((it) => [it.label, it.id]));
    check = { ...base, type: 'ORDER_SEQUENCE', items, expectedOrder: input.expectedOrderLabels.map((l) => byLabel.get(l.trim()) ?? ''), ...(input.hint?.trim() ? { hint: input.hint.trim() } : {}), ...(input.feedback?.trim() ? { feedback: input.feedback.trim() } : {}) };
  } else if (input.type === 'EXACT_NUMERIC') {
    const parsed = parseExactNumeric(input.expectedText);
    if (!parsed.ok) throw new Error(`Expected answer is not an exact number (${parsed.reason}). Enter an integer, decimal with a dot, or fraction.`);
    const s = rationalToStrings(parsed.value);
    check = { ...base, type: 'EXACT_NUMERIC', expectedRational: { n: s.n, d: s.d }, ...(input.hint?.trim() ? { hint: input.hint.trim() } : {}), ...(input.feedback?.trim() ? { feedback: input.feedback.trim() } : {}) };
  } else {
    check = { ...base, type: 'HUMAN_CHECK' };
  }
  mustOk(validateCheck(check), 'Check');
  return check;
}

export function makeRecipe(projectId: string, objectiveId: string, input: {
  title: string;
  readExcerptIds?: string[];
  readTeacherTextIds?: string[];
  practicePrompt?: string;
  checkId?: string;
  readMinutes?: number;
  practiceMinutes?: number;
  checkMinutes?: number;
}): Recipe {
  const required: Step[] = [];
  if (input.readExcerptIds?.length) {
    required.push({
      id: `${projectId}-s-${newId().slice(0, 8)}`, kind: 'READ_SOURCE', title: 'Read the source',
      estimatedMinutes: input.readMinutes ?? 3, excerptRefs: input.readExcerptIds, teacherTextRefs: [], approved: true,
    });
  }
  if (input.readTeacherTextIds?.length) {
    required.push({
      id: `${projectId}-s-${newId().slice(0, 8)}`, kind: 'READ_TEACHER', title: 'Read teacher explanation',
      estimatedMinutes: input.readMinutes ?? 3, excerptRefs: [], teacherTextRefs: input.readTeacherTextIds, approved: true,
    });
  }
  if (input.practicePrompt?.trim()) {
    required.push({
      id: `${projectId}-s-${newId().slice(0, 8)}`, kind: 'PRACTICE', title: 'Practise',
      estimatedMinutes: input.practiceMinutes ?? 3, excerptRefs: [], teacherTextRefs: [],
      promptText: input.practicePrompt.trim(), approved: true,
    });
  }
  if (input.checkId) {
    required.push({
      id: `${projectId}-s-${newId().slice(0, 8)}`, kind: 'CHECK', title: 'Check yourself',
      estimatedMinutes: input.checkMinutes ?? 2, excerptRefs: [], teacherTextRefs: [], checkId: input.checkId, approved: true,
    });
  }
  const recipe: Recipe = {
    id: `${projectId}-r-${newId().slice(0, 8)}`, revision: 1, projectId, objectiveId,
    title: input.title.trim(), requiredSteps: required, optionalSteps: [],
    reviewedAt: null, approvedRevision: null, sourceRevisionManifest: [], modifiedAt: nowIso(),
  };
  mustOk(validateRecipe(recipe), 'Catch-up block');
  return recipe;
}

/** Approve a check in place on a cloned draft (revision bump handled by Studio mutate). */
export function approveCheck(check: Check): Check {
  return { ...check, approvedRevision: check.revision, modifiedAt: nowIso() };
}

export function approveRecipe(recipe: Recipe): Recipe {
  return { ...recipe, approvedRevision: recipe.revision, reviewedAt: nowIso(), modifiedAt: nowIso() };
}
