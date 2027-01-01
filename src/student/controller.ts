import { submitCheck, emptyCheckProgress, type ActivityProgress, type CheckProgress } from '../core/verify/reducer.js';
import type { StudentPack, PackActivity } from '../core/recover/pack.js';
import type { Check } from '../core/model/schemas.js';

export function packCheckToDomain(a: PackActivity): Check | null {
  if (!a.check) return null;
  const c = a.check;
  return {
    id: c.id, revision: 1, projectId: 'pack', objectiveId: 'pack',
    prompt: c.prompt, type: c.type,
    ...(c.options ? { options: c.options.map((o) => ({ id: o.id, label: o.label, ...(o.feedback !== undefined ? { feedback: o.feedback } : {}) })) } : {}),
    ...(c.correctOptionId !== undefined ? { correctOptionId: c.correctOptionId } : {}),
    ...(c.items ? { items: c.items } : {}),
    ...(c.expectedOrder ? { expectedOrder: c.expectedOrder } : {}),
    ...(c.expected ? { expectedRational: c.expected } : {}),
    ...(c.hint !== undefined ? { hint: c.hint } : {}),
    ...(c.feedback !== undefined ? { feedback: c.feedback } : {}),
    allowReveal: c.allowReveal, approvedRevision: 1, modifiedAt: '',
  };
}

export interface PupilState {
  idx: number;
  progress: Record<string, ActivityProgress>;
  answers: Record<string, string>;
  order: Record<string, string[]>;
  feedback: Record<string, string>;
  hintsUsed: Record<string, boolean>;
  revealed: Record<string, boolean>;
}

export function initialPupilState(pack: StudentPack): PupilState {
  void pack;
  return { idx: 0, progress: {}, answers: {}, order: {}, feedback: {}, hintsUsed: {}, revealed: {} };
}

export type PupilAction =
  | { type: 'goto'; idx: number }
  | { type: 'answer'; id: string; value: string }
  | { type: 'order'; id: string; ids: string[] }
  | { type: 'hint' }
  | { type: 'reveal' }
  | { type: 'submit' }
  | { type: 'markTried' }
  | { type: 'needHelp' }
  | { type: 'skip' }
  | { type: 'human'; state: 'tried' | 'needs_help' };

function setAct(state: PupilState, id: string, patch: Partial<ActivityProgress>): Record<string, ActivityProgress> {
  const base: ActivityProgress = state.progress[id] ?? { activityId: id, visited: false, skipped: false, help: false };
  return { ...state.progress, [id]: { ...base, ...patch, skipped: patch.skipped ?? (patch.visited ? false : base.skipped) } };
}

export function revealText(current: PackActivity): string {
  const c = current.check!;
  const key = c.type === 'SINGLE_CHOICE' ? `Correct choice: ${c.options?.find((o) => o.id === c.correctOptionId)?.label ?? ''}`
    : c.type === 'ORDER_SEQUENCE' ? `Order: ${(c.expectedOrder ?? []).map((id) => c.items?.find((i) => i.id === id)?.label ?? id).join(' → ')}`
    : c.type === 'EXACT_NUMERIC' && c.expected ? `Answer: ${c.expected.d === '1' ? c.expected.n : `${c.expected.n}/${c.expected.d}`}`
    : 'Discuss this with your teacher.';
  return `Practice key — ${key}`;
}

/** Shared pupil controller: identical semantics for hosted React player and standalone file player. */
export function pupilReduce(pack: StudentPack, state: PupilState, action: PupilAction): PupilState {
  const current: PackActivity | undefined = pack.activities[state.idx];
  switch (action.type) {
    case 'goto':
      return { ...state, idx: Math.max(0, Math.min(action.idx, Math.max(0, pack.activities.length - 1))) };
    case 'answer':
      return { ...state, answers: { ...state.answers, [action.id]: action.value } };
    case 'order':
      return { ...state, order: { ...state.order, [action.id]: action.ids } };
    case 'hint': {
      if (!current?.check?.hint) return state;
      return {
        ...state,
        hintsUsed: { ...state.hintsUsed, [current.id]: true },
        feedback: { ...state.feedback, [current.id]: `Hint: ${current.check.hint}` },
      };
    }
    case 'reveal': {
      if (!current?.check?.allowReveal) return state;
      return {
        ...state,
        revealed: { ...state.revealed, [current.id]: true },
        feedback: { ...state.feedback, [current.id]: revealText(current) },
        progress: setAct(state, current.id, { visited: true }),
      };
    }
    case 'submit': {
      if (!current?.check) return state;
      const domainCheck = packCheckToDomain(current);
      if (!domainCheck) return state;
      const cp: CheckProgress = state.progress[current.id]?.check ?? emptyCheckProgress(current.check.id);
      const hintUsed = state.hintsUsed[current.id] === true;
      const answer: { selectedOptionId?: string; orderIds?: string[]; numericText?: string } =
        current.check.type === 'SINGLE_CHOICE' ? { selectedOptionId: state.answers[current.id] ?? '' }
        : current.check.type === 'ORDER_SEQUENCE' ? { orderIds: state.order[current.id] ?? current.check.items?.map((i) => i.id) ?? [] }
        : { numericText: state.answers[current.id] ?? '' };
      const r = submitCheck(domainCheck, cp, answer, {
        hintUsedBefore: hintUsed, anyHint: hintUsed,
        revealUsedBefore: state.revealed[current.id] === true, anyReveal: state.revealed[current.id] === true,
      });
      let next: PupilState = { ...state, feedback: { ...state.feedback } };
      if (r.ok) {
        next.feedback[current.id] = r.matched ? 'Matched the practice key. Well done — this is practice, not a grade.' : (r.feedback ?? 'Not yet.');
        next = { ...next, progress: setAct(next, current.id, { visited: true, check: r.progress }) };
      } else {
        next.feedback[current.id] = r.message;
        if (r.code !== 'INVALID_INPUT') next = { ...next, progress: setAct(next, current.id, { visited: true, check: r.progress }) };
      }
      return next;
    }
    case 'markTried':
      return current ? { ...state, progress: setAct(state, current.id, { visited: true }) } : state;
    case 'needHelp':
      return current ? { ...state, progress: setAct(state, current.id, { visited: false, help: true }) } : state;
    case 'skip':
      return current ? { ...state, progress: setAct(state, current.id, { visited: false, skipped: true }) } : state;
    case 'human': {
      if (!current?.check || current.check.type !== 'HUMAN_CHECK') return state;
      const check: CheckProgress = { ...emptyCheckProgress(current.check.id), humanState: action.state };
      return action.state === 'tried'
        ? { ...state, progress: setAct(state, current.id, { visited: true, check }) }
        : { ...state, progress: setAct(state, current.id, { visited: false, skipped: false, help: true, check }) };
    }
    default:
      return state;
  }
}

export function progressEntries(pack: StudentPack, state: PupilState): ActivityProgress[] {
  return pack.activities.map((a) => state.progress[a.id] ?? { activityId: a.id, visited: false, skipped: false, help: false });
}
