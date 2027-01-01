import { canonicalStringify } from '../model/canonical.js';
import { sha256OfCanonical, sha256OfText } from '../model/hash.js';
import { newId, newToken } from '../model/ids.js';
import { LIMITS, POLICY_VERSION, SCHEMA_VERSION } from '../model/limits.js';
import { nowIso } from '../model/time.js';
import type { ApprovedExcerpt, Check, Locale, Step, TeacherText } from '../model/schemas.js';
import type { RecoveryPlan } from './planner.js';

export type PackScope = 'DIRECT_SELECTED_MISSED_ESSENTIALS' | 'MAPPED_RECORDED_PREREQUISITES';
export type PackPlanStatus = 'COMPLETE' | 'PARTIAL' | 'SUPPORT_NOTE' | 'COMPLETE_EMPTY';

export interface PackText { type: 'EXCERPT'; text: string; sourceLabel: string }
export interface PackTextTeacher { type: 'TEACHER'; text: string; sourceLabel: string }

export interface PackCheck {
  id: string;
  type: 'SINGLE_CHOICE' | 'ORDER_SEQUENCE' | 'EXACT_NUMERIC' | 'HUMAN_CHECK';
  prompt: string;
  options?: { id: string; label: string; feedback?: string | undefined }[];
  correctOptionId?: string | undefined;
  items?: { id: string; label: string }[];
  expectedOrder?: string[];
  expected?: { n: string; d: string };
  hint?: string | undefined;
  feedback?: string | undefined;
  allowReveal: boolean;
}

export interface PackActivity {
  id: string;
  required: boolean;
  kind: Step['kind'];
  title: string;
  estimatedMinutes: number;
  texts?: Array<PackText | PackTextTeacher>;
  promptText?: string;
  requiresTeacher?: boolean;
  check?: PackCheck;
}

export interface StudentPack {
  schemaVersion: 1;
  policyVersion: string;
  packId: string;
  title: string;
  locale: Locale;
  scope: PackScope;
  planStatus: PackPlanStatus;
  estimatedMinutes: number;
  activities: PackActivity[];
  humanActions: string[];
  token?: string;
  semanticPlanHash: string;
  createdAt: string;
  packHash: string;
}

export interface PackBuildInputs {
  plan: RecoveryPlan;
  title: string;
  locale: Locale;
  excerpts: Map<string, ApprovedExcerpt>;
  teacherTexts: Map<string, TeacherText>;
  checks: Map<string, Check>;
  optionalStepsById: Map<string, Step>;
  includeToken: boolean;
  exportKind: 'PACK' | 'SUPPORT_NOTE';
  packIdOverride?: string | undefined;
  createdAtOverride?: string | undefined;
}

function publicCheck(check: Check, localId: string): PackCheck {
  const base: PackCheck = { id: localId, type: check.type, prompt: check.prompt, allowReveal: check.allowReveal };
  if (check.type === 'SINGLE_CHOICE') {
    base.options = (check.options ?? []).map((o) => ({ id: o.id, label: o.label, ...(o.feedback !== undefined ? { feedback: o.feedback } : {}) }));
    base.correctOptionId = check.correctOptionId;
  }
  if (check.type === 'ORDER_SEQUENCE') {
    base.items = (check.items ?? []).map((i) => ({ id: i.id, label: i.label }));
    base.expectedOrder = [...(check.expectedOrder ?? [])];
  }
  if (check.type === 'EXACT_NUMERIC') {
    base.expected = { n: check.expectedRational!.n, d: check.expectedRational!.d };
  }
  if (check.hint !== undefined) base.hint = check.hint;
  if (check.feedback !== undefined) base.feedback = check.feedback;
  return base;
}

/** Allowlist transform (§9.1): only approved public data crosses into the pupil pack. */
export async function buildPack(inputs: PackBuildInputs): Promise<{ pack: StudentPack; byteLength: number }> {
  const { plan } = inputs;
  if (plan.outcome === 'INVALID') throw new Error('Cannot export an invalid plan');

  const activities: PackActivity[] = [];
  let seq = 0;
  let checkSeq = 0;
  const minutesOf = (steps: Step[]): number => steps.reduce((s, x) => s + x.estimatedMinutes, 0);

  const stepToActivity = (step: Step, required: boolean): PackActivity => {
    seq += 1;
    const act: PackActivity = {
      id: `a${String(seq).padStart(3, '0')}`,
      required,
      kind: step.kind,
      title: step.title,
      estimatedMinutes: step.estimatedMinutes,
    };
    const texts: Array<PackText | PackTextTeacher> = [];
    for (const ref of step.excerptRefs) {
      const ex = inputs.excerpts.get(ref);
      if (!ex) throw new Error(`Missing approved excerpt ${ref}`);
      texts.push({ type: 'EXCERPT', text: ex.excerptText, sourceLabel: ex.publicSourceLabel });
    }
    for (const ref of step.teacherTextRefs) {
      const tt = inputs.teacherTexts.get(ref);
      if (!tt) throw new Error(`Missing teacher text ${ref}`);
      texts.push({ type: 'TEACHER', text: tt.text, sourceLabel: tt.approvalLabel ?? 'Teacher explanation' });
    }
    if (texts.length) act.texts = texts;
    if (step.promptText !== undefined) act.promptText = step.promptText;
    if (step.requiresTeacher !== undefined) act.requiresTeacher = step.requiresTeacher;
    if (step.kind === 'CHECK') {
      const check = inputs.checks.get(step.checkId ?? '');
      if (!check) throw new Error('Missing check for CHECK step');
      checkSeq += 1;
      act.check = publicCheck(check, `c${String(checkSeq).padStart(3, '0')}`);
    }
    return act;
  };

  if (inputs.exportKind === 'PACK') {
    if (plan.scheduledRequired.length === 0 && plan.outcome !== 'COMPLETE_EMPTY') {
      throw new Error('No scheduled activities; export a support note instead');
    }
    for (const block of plan.scheduledRequired) {
      for (const step of block.steps) activities.push(stepToActivity(step, true));
    }
    for (const opt of plan.scheduledOptional) {
      const step = inputs.optionalStepsById.get(opt.stepId);
      if (!step) throw new Error(`Missing optional step ${opt.stepId}`);
      activities.push(stepToActivity(step, false));
    }
  }
  void minutesOf;

  const humanActions: string[] = [];
  const unresolvedRows = plan.rows.filter((r) => ['CONFIRM_NEED', 'HUMAN_ACTION', 'MISSING_MATERIAL', 'STALE_APPROVAL', 'BLOCKED_PREREQUISITE', 'OVER_BUDGET', 'PACK_LIMIT'].includes(r.status));
  if (unresolvedRows.length > 0 || plan.outcome === 'PARTIAL' || plan.outcome === 'UNRESOLVED' || inputs.exportKind === 'SUPPORT_NOTE' || plan.outcome === 'COMPLETE_EMPTY') {
    humanActions.push('Talk to your teacher about anything you still need to practise or understand.');
  }

  const estimatedMinutes = activities.reduce((s, a) => s + a.estimatedMinutes, 0);
  const planStatus: PackPlanStatus = inputs.exportKind === 'SUPPORT_NOTE'
    ? 'SUPPORT_NOTE'
    : plan.outcome === 'COMPLETE_EMPTY' ? 'COMPLETE_EMPTY'
    : plan.outcome === 'PARTIAL' ? 'PARTIAL' : 'COMPLETE';

  const packWithoutHash: Omit<StudentPack, 'packHash'> = {
    schemaVersion: SCHEMA_VERSION,
    policyVersion: POLICY_VERSION,
    packId: inputs.packIdOverride ?? `pack_${newId().slice(0, 8)}`,
    title: inputs.title.slice(0, 120),
    locale: inputs.locale,
    scope: plan.mode === 'DIRECT' ? 'DIRECT_SELECTED_MISSED_ESSENTIALS' : 'MAPPED_RECORDED_PREREQUISITES',
    planStatus,
    estimatedMinutes,
    activities,
    humanActions,
    ...(inputs.includeToken ? { token: newToken() } : {}),
    semanticPlanHash: plan.semanticHash,
    createdAt: inputs.createdAtOverride ?? nowIso(),
  };
  const packHash = await sha256OfCanonical(packWithoutHash);
  const pack: StudentPack = { ...packWithoutHash, packHash };
  const byteLength = new TextEncoder().encode(canonicalStringify(pack)).length;
  if (byteLength > LIMITS.maxPackBytes) throw new Error('PACK_BYTES');
  return { pack, byteLength };
}

export async function verifyPackHash(pack: StudentPack): Promise<boolean> {
  const { packHash, ...rest } = pack;
  return (await sha256OfCanonical(rest)) === packHash;
}

export function validatePackShape(pack: StudentPack): string[] {
  const issues: string[] = [];
  if (pack.schemaVersion !== 1) issues.push('schemaVersion must be 1');
  if (pack.policyVersion !== POLICY_VERSION) issues.push('policyVersion mismatch');
  const sum = pack.activities.reduce((s, a) => s + a.estimatedMinutes, 0);
  if (sum !== pack.estimatedMinutes) issues.push('estimatedMinutes != activity sum');
  if (pack.activities.length > LIMITS.maxPackSteps) issues.push('too many activities');
  if (!/^[0-9a-f]{64}$/.test(pack.packHash)) issues.push('packHash must be 64 hex');
  if (!/^[0-9a-f]{64}$/.test(pack.semanticPlanHash)) issues.push('semanticPlanHash must be 64 hex');
  if (pack.planStatus === 'SUPPORT_NOTE' || pack.planStatus === 'COMPLETE_EMPTY') {
    if (pack.activities.length !== 0) issues.push('note packs have no activities');
    if (pack.estimatedMinutes !== 0) issues.push('note packs have 0 minutes');
    if (pack.humanActions.length === 0) issues.push('note packs need human actions');
  }
  for (const a of pack.activities) {
    if (a.estimatedMinutes < 1) issues.push(`activity ${a.id} minutes < 1`);
    if (a.title.length > 120) issues.push(`activity ${a.id} title too long`);
  }
  return issues;
}

export async function packBytes(pack: StudentPack): Promise<number> {
  return sha256OfText(canonicalStringify(pack)).then(() => new TextEncoder().encode(canonicalStringify(pack)).length);
}
