import { cmpId, sortIds } from '../model/ids.js';
import { LIMITS, POLICY_VERSION } from '../model/limits.js';
import { canonicalStringify } from '../model/canonical.js';
import { sha256OfCanonical } from '../model/hash.js';
import type { Lesson, Objective, PlanningRequest, Recipe, Step } from '../model/schemas.js';
import { computeTrace, type TraceItem } from '../trace/trace.js';
import type { ValidatedGraph } from '../map/validate.js';

export type PlanOutcomeStatus =
  | 'SCHEDULED_REQUIRED' | 'ACCEPTED_WITH_REASON' | 'CONFIRM_NEED' | 'HUMAN_ACTION'
  | 'MISSING_MATERIAL' | 'STALE_APPROVAL' | 'BLOCKED_PREREQUISITE' | 'OVER_BUDGET'
  | 'PACK_LIMIT' | 'OPTIONAL_OMITTED' | 'OPTIONAL_SCHEDULED';

export interface PlanRow {
  objectiveId: string;
  status: PlanOutcomeStatus;
  reasonCodes: string[];
  blockedBy: string[];
  estimatedMinutes?: number;
  remainingAtDecision?: number;
}

export type PlanOutcome = 'COMPLETE' | 'COMPLETE_EMPTY' | 'PARTIAL' | 'UNRESOLVED' | 'INVALID';

export interface RecoveryPlan {
  requestId: string;
  mode: PlanningRequest['mode'];
  outcome: PlanOutcome;
  trace: TraceItem[];
  scheduledRequired: Array<{ objectiveId: string; recipeId: string; steps: Step[]; minutes: number }>;
  scheduledOptional: Array<{ objectiveId: string; stepId: string; minutes: number }>;
  rows: PlanRow[];
  budgetMinutes: number;
  scheduledMinutes: number;
  requiredTotalKnownMinutes: number;
  unknownDurationCount: number;
  stepCount: number;
  invalidReasons: string[];
  semanticHash: string;
  setupIssues: string[];
}

export interface PlannerInputs {
  objectives: Map<string, Objective>;
  lessons: Map<string, Lesson>;
  recipes: Map<string, Recipe>;
  graph: ValidatedGraph;
  /** Current content hash per recipe (revision+text digest) for staleness checks. */
  recipeContentHash: Map<string, string>;
  approvedExcerptIds: Set<string>;
  approvedTeacherTextIds: Set<string>;
  maxPackStepsOverride?: number;
}

export function recipeState(recipe: Recipe | undefined, inputs: PlannerInputs): 'READY' | 'INCOMPLETE' | 'CONTACT_ONLY' | 'MISSING' {
  if (!recipe) return 'MISSING';
  if (recipe.approvedRevision !== recipe.revision) return 'INCOMPLETE';
  const steps = recipe.requiredSteps;
  const allStepsApproved = steps.every((s) => s.approved);
  if (!allStepsApproved) return 'INCOMPLETE';
  const hasExplanation = steps.some((s) =>
    s.kind === 'READ_SOURCE' ? s.excerptRefs.some((id) => inputs.approvedExcerptIds.has(id)) :
    s.kind === 'READ_TEACHER' ? s.teacherTextRefs.some((id) => inputs.approvedTeacherTextIds.has(id)) :
    s.kind === 'PRACTICE' ? (s.excerptRefs.length > 0 || s.teacherTextRefs.length > 0) : false);
  const hasActivity = steps.some((s) => s.kind === 'CHECK' || s.kind === 'PRACTICE' || s.kind === 'READ_SOURCE' || s.kind === 'READ_TEACHER' || s.kind === 'DISCUSS');
  const onlyDiscuss = steps.length > 0 && steps.every((s) => s.kind === 'DISCUSS');
  if (onlyDiscuss) return 'CONTACT_ONLY';
  if (!hasExplanation || !hasActivity) return 'INCOMPLETE';
  return 'READY';
}

function priorityKey(
  item: TraceItem,
  req: PlanningRequest,
  objectives: Map<string, Objective>,
  lessons: Map<string, Lesson>,
): [number, number, number, number, string] {
  const obj = objectives.get(item.objectiveId);
  const lessonOrdinal = obj ? (lessons.get(obj.lessonId)?.ordinal ?? 0) : 0;
  const objOrder = obj?.order ?? 0;
  if (req.mode === 'DIRECT') return [lessonOrdinal, objOrder, 0, 0, item.objectiveId];
  // Mapped: earliest target (lessonOrdinal, objectiveOrder), then more targets first.
  let bestT: [number, number] = [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  for (const tId of item.neededForTargetIds) {
    const t = objectives.get(tId);
    if (!t) continue;
    const tl = lessons.get(t.lessonId)?.ordinal ?? 0;
    if (tl < bestT[0] || (tl === bestT[0] && t.order < bestT[1])) bestT = [tl, t.order];
  }
  const targetCountTerm = -item.neededForTargetIds.length;
  return [bestT[0], bestT[1], targetCountTerm, lessonOrdinal * 100000 + objOrder, item.objectiveId];
}

function comparePriorityKeys(a: [number, number, number, number, string], b: [number, number, number, number, string]): number {
  const [a0, a1, a2, a3, a4] = a;
  const [b0, b1, b2, b3, b4] = b;
  if (a0 !== b0) return a0 - b0;
  if (a1 !== b1) return a1 - b1;
  if (a2 !== b2) return a2 - b2;
  if (a3 !== b3) return a3 - b3;
  return cmpId(a4, b4);
}

/** Deterministic Kahn over the trace's effective obligations (accepted/unavailable included as nodes). */
export function topoOrder(
  items: Map<string, TraceItem>,
  incomingById: Map<string, string[]>,
  keyOf: (id: string) => [number, number, number, number, string],
): string[] {
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of items.keys()) { indegree.set(id, 0); outgoing.set(id, []); }
  for (const [id, preds] of incomingById) {
    if (!items.has(id)) continue;
    for (const p of preds) {
      if (!items.has(p)) continue;
      outgoing.get(p)!.push(id);
      indegree.set(id, (indegree.get(id) ?? 0) + 1);
    }
  }
  const ready: string[] = [];
  for (const [id, d] of indegree) if (d === 0) ready.push(id);
  const order: string[] = [];
  const keyCache = new Map<string, [number, number, number, number, string]>();
  const key = (id: string): [number, number, number, number, string] => {
    let k = keyCache.get(id);
    if (!k) { k = keyOf(id); keyCache.set(id, k); }
    return k;
  };
  while (ready.length) {
    ready.sort((a, b) => comparePriorityKeys(key(a), key(b)));
    const next = ready.shift()!;
    order.push(next);
    for (const dep of outgoing.get(next) ?? []) {
      const d = (indegree.get(dep) ?? 0) - 1;
      indegree.set(dep, d);
      if (d === 0) ready.push(dep);
    }
  }
  return order;
}

/** Exact scope binding for dispositions (Studio uses the same formula):
 * sorted target IDs joined with '+' and '|' + mode. An acceptance recorded
 * for a different target set/mode is stale and must not be honoured. */
export function scopeTargetFingerprintFor(targetObjectiveIds: readonly string[], mode: PlanningRequest['mode']): string {
  return [...targetObjectiveIds].sort().join('+') + '|' + mode;
}

export async function computePlan(req: PlanningRequest, inputs: PlannerInputs): Promise<RecoveryPlan> {
  const invalidReasons: string[] = [];
  const setupIssues: string[] = [];

  if (!Number.isInteger(req.budgetMinutes) || req.budgetMinutes < LIMITS.minBudgetMinutes || req.budgetMinutes > LIMITS.maxBudgetMinutes) {
    invalidReasons.push('REQUEST_BUDGET_INVALID');
  }
  if (req.mode === 'MAPPED') {
    if (req.targetObjectiveIds.length === 0) invalidReasons.push('TARGET_EMPTY');
    if (!inputs.graph.ok) {
      for (const i of inputs.graph.issues) invalidReasons.push(i.code);
    }
    // Explicit need outside raw closure is invalid (checked after trace).
  } else {
    if (req.missedLessonIds.length === 0 && req.explicitNeedObjectiveIds.length === 0) {
      invalidReasons.push('REQUEST_EMPTY');
    }
  }
  // Contradictory dispositions: two entries for same objective with different status.
  {
    const seen = new Map<string, string>();
    for (const d of req.dispositions) {
      const prev = seen.get(d.objectiveId);
      if (prev && prev !== d.status) invalidReasons.push('REQUEST_CONFLICT');
      seen.set(d.objectiveId, d.status);
    }
  }

  // G09/R07: an ACCEPTED disposition is scoped to the exact target set and
  // mode it was confirmed for. If targets/mode changed, the acceptance is
  // stale -> request INVALID (no scheduling) until the teacher re-confirms.
  {
    const expectedFp = scopeTargetFingerprintFor(req.targetObjectiveIds, req.mode);
    for (const d of req.dispositions) {
      if (d.status === 'ACCEPTED_FOR_THIS_PLAN' && d.scopeTargetFingerprint !== expectedFp) {
        invalidReasons.push('DISPOSITION_SCOPE_STALE');
      }
    }
  }

  const trace = computeTrace(req, inputs.graph, inputs.objectives, inputs.lessons);

  if (req.mode === 'MAPPED') {
    for (const id of req.explicitNeedObjectiveIds) {
      if (!trace.rawClosureIds.includes(id)) invalidReasons.push('NEED_OUTSIDE_CLOSURE');
    }
    // NEED behind accepted cut with no other effective path -> conflict.
    const effectiveIds = new Set(trace.items.keys());
    for (const id of trace.behindCutIds) {
      if (req.explicitNeedObjectiveIds.includes(id) && !effectiveIds.has(id)) invalidReasons.push('REQUEST_CONFLICT');
    }
    for (const id of trace.unconfirmedNoPrereqTargetIds) setupIssues.push(`TARGET_NO_PREREQ_UNCONFIRMED:${id}`);
  } else {
    // Direct: missed lessons with no essentials -> setup unresolved, not empty.
    for (const lessonId of req.missedLessonIds) {
      const lesson = inputs.lessons.get(lessonId);
      if (!lesson) { setupIssues.push(`LESSON_MISSING:${lessonId}`); continue; }
      if (lesson.instructionState !== 'TAUGHT') { setupIssues.push(`LESSON_NOT_TAUGHT:${lessonId}`); continue; }
      const hasSelected = lesson.objectiveIds.some((oid) => {
        const o = inputs.objectives.get(oid);
        return o && (o.importance === 'ESSENTIAL' || req.explicitNeedObjectiveIds.includes(oid));
      });
      if (!hasSelected) setupIssues.push(`MISSED_LESSON_NO_ESSENTIALS:${lessonId}`);
      const hasUnapproved = lesson.objectiveIds.some((oid) => {
        const o = inputs.objectives.get(oid);
        return o && o.approvedRevision !== o.revision;
      });
      if (hasUnapproved) setupIssues.push(`LESSON_UNAPPROVED_OBJECTIVES:${lessonId}`);
    }
  }

  const maxPackSteps = inputs.maxPackStepsOverride ?? LIMITS.maxPackSteps;
  const items = trace.items;
  const incomingById = new Map<string, string[]>();
  for (const item of items.values()) {
    incomingById.set(item.objectiveId, req.mode === 'MAPPED' ? item.predecessorIds : []);
  }
  const keyOf = (id: string): [number, number, number, number, string] => {
    const item = items.get(id)!;
    const k = priorityKey(item, req, inputs.objectives, inputs.lessons);
    // Priority: earliest target, then -targetCount, then node lesson/objective, then ID.
    const obj = inputs.objectives.get(id);
    const nodeLesson = obj ? (inputs.lessons.get(obj.lessonId)?.ordinal ?? 0) : 0;
    const nodeOrder = obj?.order ?? 0;
    if (req.mode === 'DIRECT') return [nodeLesson, nodeOrder, 0, 0, id];
    return [k[0], k[1], k[2], nodeLesson * 100000 + nodeOrder, id];
  };
  const order = topoOrder(items, incomingById, keyOf);

  let remaining = req.budgetMinutes;
  let stepCount = 0;
  let scheduledMinutes = 0;
  const rows: PlanRow[] = [];
  const outcomeById = new Map<string, PlanOutcomeStatus>();
  const scheduledRequired: RecoveryPlan['scheduledRequired'] = [];
  const scheduledOptional: RecoveryPlan['scheduledOptional'] = [];
  let requiredTotalKnownMinutes = 0;
  let unknownDurationCount = 0;

  const recipeFor = (obj: Objective): Recipe | undefined => obj.primaryRecipeId ? inputs.recipes.get(obj.primaryRecipeId) : undefined;

  // Pre-compute known minutes / unknown counts over definite needs.
  for (const item of items.values()) {
    if (item.state !== 'DEFINITE_NEED') continue;
    const obj = inputs.objectives.get(item.objectiveId)!;
    const recipe = recipeFor(obj);
    const state = recipeState(recipe, inputs);
    if (recipe && state !== 'MISSING') {
      requiredTotalKnownMinutes += recipe.requiredSteps.reduce((s, st) => s + st.estimatedMinutes, 0);
    } else {
      unknownDurationCount += 1;
    }
  }

  for (const id of order) {
    const item = items.get(id)!;
    const obj = inputs.objectives.get(id)!;
    if (item.state === 'ACCEPTED') {
      outcomeById.set(id, 'ACCEPTED_WITH_REASON');
      rows.push({ objectiveId: id, status: 'ACCEPTED_WITH_REASON', reasonCodes: ['ACCEPTED_FOR_THIS_PLAN'], blockedBy: [] });
      continue;
    }
    if (item.state === 'CONFIRM_NEED') {
      outcomeById.set(id, 'CONFIRM_NEED');
      rows.push({ objectiveId: id, status: 'CONFIRM_NEED', reasonCodes: ['UNKNOWN_NEED'], blockedBy: [] });
      continue;
    }
    if (item.state === 'DEFER_HUMAN' || item.state === 'UNAVAILABLE') {
      outcomeById.set(id, 'HUMAN_ACTION');
      rows.push({ objectiveId: id, status: 'HUMAN_ACTION', reasonCodes: item.state === 'DEFER_HUMAN' ? ['DEFER_TO_HUMAN'] : ['NOT_TAUGHT'], blockedBy: [] });
      continue;
    }
    // DEFINITE_NEED
    const recipe = recipeFor(obj);
    const rState = recipeState(recipe, inputs);
    if (rState === 'MISSING' || rState === 'CONTACT_ONLY') {
      outcomeById.set(id, 'MISSING_MATERIAL');
      rows.push({ objectiveId: id, status: 'MISSING_MATERIAL', reasonCodes: [rState === 'MISSING' ? 'MISSING_MATERIAL' : 'HUMAN_ACTION_ONLY'], blockedBy: [] });
      continue;
    }
    if (rState === 'INCOMPLETE') {
      const stale = recipe!.approvedRevision !== recipe!.revision || recipe!.requiredSteps.some((s) => !s.approved);
      outcomeById.set(id, stale ? 'STALE_APPROVAL' : 'MISSING_MATERIAL');
      rows.push({ objectiveId: id, status: stale ? 'STALE_APPROVAL' : 'MISSING_MATERIAL', reasonCodes: [stale ? 'STALE_APPROVAL' : 'RECIPE_INCOMPLETE'], blockedBy: [] });
      continue;
    }
    const blockers = (item.predecessorIds ?? []).filter((p) => {
      if (req.mode === 'DIRECT') return false;
      if (!items.has(p)) return false; // accepted-cut ancestors are satisfied by the cut node itself
      const st = outcomeById.get(p);
      return st !== 'ACCEPTED_WITH_REASON' && st !== 'SCHEDULED_REQUIRED';
    }).sort(cmpId);
    // Also blocked if an effective predecessor is accepted? No: accepted satisfies.
    const effectiveBlockers = blockers.filter((p) => items.get(p)?.state !== 'ACCEPTED');
    if (effectiveBlockers.length > 0) {
      outcomeById.set(id, 'BLOCKED_PREREQUISITE');
      rows.push({ objectiveId: id, status: 'BLOCKED_PREREQUISITE', reasonCodes: ['BLOCKED_PREREQUISITE'], blockedBy: effectiveBlockers });
      continue;
    }
    const cost = recipe!.requiredSteps.reduce((s, st) => s + st.estimatedMinutes, 0);
    if (cost > remaining) {
      outcomeById.set(id, 'OVER_BUDGET');
      rows.push({ objectiveId: id, status: 'OVER_BUDGET', reasonCodes: ['OVER_BUDGET'], blockedBy: [], estimatedMinutes: cost, remainingAtDecision: remaining });
      continue;
    }
    if (stepCount + recipe!.requiredSteps.length > maxPackSteps) {
      outcomeById.set(id, 'PACK_LIMIT');
      rows.push({ objectiveId: id, status: 'PACK_LIMIT', reasonCodes: ['PACK_LIMIT'], blockedBy: [], estimatedMinutes: cost });
      continue;
    }
    scheduledRequired.push({ objectiveId: id, recipeId: recipe!.id, steps: recipe!.requiredSteps, minutes: cost });
    remaining -= cost;
    scheduledMinutes += cost;
    stepCount += recipe!.requiredSteps.length;
    outcomeById.set(id, 'SCHEDULED_REQUIRED');
    rows.push({ objectiveId: id, status: 'SCHEDULED_REQUIRED', reasonCodes: [], blockedBy: [], estimatedMinutes: cost });
  }

  const mandatoryUnresolved = rows.some((r) =>
    ['CONFIRM_NEED', 'HUMAN_ACTION', 'MISSING_MATERIAL', 'STALE_APPROVAL', 'BLOCKED_PREREQUISITE', 'OVER_BUDGET', 'PACK_LIMIT'].includes(r.status));

  if (req.optionalPractice && !mandatoryUnresolved && setupIssues.length === 0) {
    for (const block of scheduledRequired) {
      const recipe = inputs.recipes.get(block.recipeId)!;
      for (const step of recipe.optionalSteps) {
        if (!step.approved) {
          rows.push({ objectiveId: block.objectiveId, status: 'OPTIONAL_OMITTED', reasonCodes: ['STEP_NOT_APPROVED'], blockedBy: [], estimatedMinutes: step.estimatedMinutes });
          continue;
        }
        if (step.estimatedMinutes > remaining || stepCount + 1 > maxPackSteps) {
          rows.push({ objectiveId: block.objectiveId, status: 'OPTIONAL_OMITTED', reasonCodes: ['OVER_BUDGET'], blockedBy: [], estimatedMinutes: step.estimatedMinutes, remainingAtDecision: remaining });
          continue;
        }
        scheduledOptional.push({ objectiveId: block.objectiveId, stepId: step.id, minutes: step.estimatedMinutes });
        rows.push({ objectiveId: block.objectiveId, status: 'OPTIONAL_SCHEDULED', reasonCodes: [], blockedBy: [], estimatedMinutes: step.estimatedMinutes });
        remaining -= step.estimatedMinutes;
        scheduledMinutes += step.estimatedMinutes;
        stepCount += 1;
      }
    }
  } else if (req.optionalPractice) {
    for (const block of scheduledRequired) {
      const recipe = inputs.recipes.get(block.recipeId)!;
      for (const step of recipe.optionalSteps) {
        rows.push({ objectiveId: block.objectiveId, status: 'OPTIONAL_OMITTED', reasonCodes: ['MANDATORY_UNRESOLVED'], blockedBy: [], estimatedMinutes: step.estimatedMinutes });
      }
    }
  }

  if (invalidReasons.length > 0) { scheduledRequired.length = 0; scheduledOptional.length = 0; scheduledMinutes = 0; stepCount = 0; }
  let outcome: PlanOutcome;
  if (invalidReasons.length > 0) outcome = 'INVALID';
  else if (scheduledRequired.length > 0 && !mandatoryUnresolved && setupIssues.length === 0) outcome = 'COMPLETE';
  else if (scheduledRequired.length === 0 && !mandatoryUnresolved && setupIssues.length === 0) outcome = 'COMPLETE_EMPTY';
  else if (scheduledRequired.length > 0) outcome = 'PARTIAL';
  else outcome = 'UNRESOLVED';

  const semanticPayload = {
    policyVersion: POLICY_VERSION,
    mode: req.mode,
    targetObjectiveIds: sortIds(req.targetObjectiveIds),
    scheduled: scheduledRequired.map((b) => ({
      objectiveId: b.objectiveId,
      recipeId: b.recipeId,
      recipeRevision: inputs.recipes.get(b.recipeId)?.revision ?? 0,
      steps: b.steps.map((s) => ({ id: s.id, kind: s.kind, minutes: s.estimatedMinutes })),
    })),
    scheduledOptionalStepIds: scheduledOptional.map((o) => o.stepId).sort(cmpId),
    budgetMinutes: req.budgetMinutes,
    optionalPractice: req.optionalPractice,
    locale: req.locale,
    dispositions: [...req.dispositions].map((d) => ({ o: d.objectiveId, r: d.objectiveRevision, s: d.status, f: d.scopeTargetFingerprint })).sort((a, b) => cmpId(a.o, b.o)),
    unresolved: rows.filter((r) => !['SCHEDULED_REQUIRED', 'ACCEPTED_WITH_REASON', 'OPTIONAL_SCHEDULED'].includes(r.status))
      .map((r) => ({ o: r.objectiveId, s: r.status })).sort((a, b) => cmpId(a.o, b.o)),
  };
  const semanticHash = await sha256OfCanonical(semanticPayload);

  return {
    requestId: req.id,
    mode: req.mode,
    outcome,
    trace: [...items.values()].sort((a, b) => cmpId(a.objectiveId, b.objectiveId)),
    scheduledRequired,
    scheduledOptional,
    rows,
    budgetMinutes: req.budgetMinutes,
    scheduledMinutes,
    requiredTotalKnownMinutes,
    unknownDurationCount,
    stepCount,
    invalidReasons: [...new Set(invalidReasons)].sort(cmpId),
    semanticHash,
    setupIssues: [...setupIssues].sort(cmpId),
  };
}

export function planCanonicalString(plan: RecoveryPlan): string {
  return canonicalStringify({
    outcome: plan.outcome,
    scheduled: plan.scheduledRequired.map((b) => b.objectiveId),
    minutes: plan.scheduledMinutes,
  });
}
