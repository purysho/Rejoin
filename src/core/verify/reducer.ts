import { parseExactNumeric, rationalsEqual, type Rational } from './rational.js';
import type { Check } from '../model/schemas.js';

export type Outcome = 'matched' | 'not_matched' | 'none';
export type HumanState = 'not_checked' | 'tried' | 'needs_help';

export interface CheckProgress {
  checkId: string;
  validAttempts: number;
  firstIndependent: Outcome;
  firstOutcome: Outcome;
  hintBeforeFirst: boolean;
  revealBeforeFirst: boolean;
  anyHint: boolean;
  anyReveal: boolean;
  lastOutcome: Outcome;
  laterMatched: boolean;
  humanState: HumanState;
}

export interface ActivityProgress {
  activityId: string;
  visited: boolean;
  skipped: boolean;
  help: boolean;
  check?: CheckProgress;
}

export function emptyCheckProgress(checkId: string): CheckProgress {
  return {
    checkId, validAttempts: 0, firstIndependent: 'none', firstOutcome: 'none',
    hintBeforeFirst: false, revealBeforeFirst: false, anyHint: false, anyReveal: false,
    lastOutcome: 'none', laterMatched: false, humanState: 'not_checked',
  };
}

export type SubmitResult =
  | { ok: true; matched: boolean; feedback: string; progress: CheckProgress }
  | { ok: false; code: 'INVALID_INPUT' | 'LIMIT_REACHED' | 'HUMAN_CHECK'; message: string; progress: CheckProgress };

export const MAX_ATTEMPTS_PER_CHECK = 20;

export function submitCheck(
  check: Check,
  progress: CheckProgress,
  answer: { selectedOptionId?: string; orderIds?: string[]; numericText?: string },
  opts: { hintUsedBefore?: boolean; revealUsedBefore?: boolean; anyHint?: boolean; anyReveal?: boolean } = {},
): SubmitResult {
  const p: CheckProgress = { ...progress };
  if (opts.anyHint) p.anyHint = true;
  if (opts.anyReveal) p.anyReveal = true;
  if (check.type === 'HUMAN_CHECK') {
    return { ok: false, code: 'HUMAN_CHECK', message: 'This is a teacher-review checkpoint; it is not machine-scored.', progress: p };
  }
  if (p.validAttempts >= MAX_ATTEMPTS_PER_CHECK) {
    return { ok: false, code: 'LIMIT_REACHED', message: 'You have tried this many times. Review the material or ask your teacher for help.', progress: p };
  }
  let matched: boolean | null = null;
  const invalid = (message: string): SubmitResult => ({ ok: false, code: 'INVALID_INPUT', message, progress: p });

  if (check.type === 'SINGLE_CHOICE') {
    if (!answer.selectedOptionId) return invalid('Choose one answer first.');
    if (!check.options?.some((o) => o.id === answer.selectedOptionId)) return invalid('That answer choice is not available.');
    matched = answer.selectedOptionId === check.correctOptionId;
  } else if (check.type === 'ORDER_SEQUENCE') {
    const ids = answer.orderIds ?? [];
    const itemIds = (check.items ?? []).map((i) => i.id);
    if (ids.length !== itemIds.length || new Set(ids).size !== ids.length || !ids.every((x) => itemIds.includes(x))) {
      return invalid('Put every item in order once, then check.');
    }
    matched = ids.length === (check.expectedOrder ?? []).length && ids.every((v, i) => v === check.expectedOrder![i]);
  } else if (check.type === 'EXACT_NUMERIC') {
    const parsed = parseExactNumeric(answer.numericText ?? '');
    if (!parsed.ok) {
      return invalid('Enter an integer, decimal with a dot, or fraction with a positive denominator.');
    }
    const expected: Rational = { n: BigInt(check.expectedRational!.n), d: BigInt(check.expectedRational!.d) };
    matched = rationalsEqual(parsed.value, expected);
  }
  if (matched === null) return invalid('Answer not checked.');

  const assistedBefore = p.validAttempts === 0 && (opts.hintUsedBefore === true || opts.revealUsedBefore === true);
  if (p.validAttempts === 0) {
    p.firstOutcome = matched ? 'matched' : 'not_matched';
    p.hintBeforeFirst = opts.hintUsedBefore === true;
    p.revealBeforeFirst = opts.revealUsedBefore === true;
    p.firstIndependent = assistedBefore ? 'none' : p.firstOutcome;
  } else if (matched) {
    p.laterMatched = true;
  }
  p.validAttempts += 1;
  p.lastOutcome = matched ? 'matched' : 'not_matched';
  if (p.validAttempts === 1) p.lastOutcome = p.firstOutcome;
  const feedback = matched
    ? 'Your answer matched the provided key.'
    : (check.feedback ?? 'Not yet. Review the material or ask for help.');
  return { ok: true, matched, feedback, progress: p };
}

export function validateCheckProgressInvariants(p: CheckProgress, checkType?: string): string[] {
  const issues: string[] = [];
  if (checkType === 'HUMAN_CHECK') {
    if (p.validAttempts !== 0) issues.push('human check must have zero valid attempts');
    if (p.firstOutcome !== 'none' || p.lastOutcome !== 'none') issues.push('human check outcomes must be none');
    return issues;
  }
  if (p.validAttempts === 0) {
    if (p.firstOutcome !== 'none' || p.lastOutcome !== 'none' || p.firstIndependent !== 'none') issues.push('zero attempts requires none outcomes');
    if (p.laterMatched) issues.push('laterMatched requires attempts');
    if (p.hintBeforeFirst || p.revealBeforeFirst) issues.push('before-first flags require a first attempt');
  } else {
    if (p.firstOutcome === 'none') issues.push('attempts require firstOutcome');
    if (p.hintBeforeFirst || p.revealBeforeFirst) {
      if (p.firstIndependent !== 'none') issues.push('assisted first attempt cannot be independent');
    }
    if (p.validAttempts === 1 && p.lastOutcome !== p.firstOutcome) issues.push('single attempt lastOutcome must equal firstOutcome');
    if (p.laterMatched && p.validAttempts < 2) issues.push('laterMatched requires at least 2 attempts');
  }
  if (p.validAttempts > MAX_ATTEMPTS_PER_CHECK) issues.push('attempts exceed limit');
  return issues;
}
