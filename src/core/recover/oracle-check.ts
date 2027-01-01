import type { RecoveryPlan } from './planner.js';
import type { Recipe } from '../model/schemas.js';

/** Independent invariant oracle (§7.4): re-derives checks without planner code paths. */
export function oracleValidatePlan(plan: RecoveryPlan, recipes: Map<string, Recipe>): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  let sum = 0;
  let steps = 0;
  for (const block of plan.scheduledRequired) {
    if (seen.has(block.objectiveId)) issues.push(`duplicate scheduled objective ${block.objectiveId}`);
    seen.add(block.objectiveId);
    const recipe = recipes.get(block.recipeId);
    if (!recipe) { issues.push(`missing recipe ${block.recipeId}`); continue; }
    if (recipe.objectiveId !== block.objectiveId) issues.push(`recipe/objective mismatch ${block.objectiveId}`);
    if (recipe.approvedRevision !== recipe.revision) issues.push(`unapproved recipe scheduled ${block.recipeId}`);
    const expectedCost = recipe.requiredSteps.reduce((s, x) => s + x.estimatedMinutes, 0);
    if (expectedCost !== block.minutes) issues.push(`cost mismatch ${block.objectiveId}`);
    if (block.steps.length !== recipe.requiredSteps.length) issues.push(`step count mismatch ${block.objectiveId}`);
    if (recipe.requiredSteps.some((s) => !s.approved)) issues.push(`unapproved step scheduled ${block.objectiveId}`);
    sum += block.minutes;
    steps += block.steps.length;
  }
  for (const opt of plan.scheduledOptional) {
    sum += opt.minutes;
    steps += 1;
    if (!seen.has(opt.objectiveId)) issues.push(`optional without required block ${opt.objectiveId}`);
  }
  if (sum !== plan.scheduledMinutes) issues.push(`scheduledMinutes mismatch oracle=${sum} plan=${plan.scheduledMinutes}`);
  if (steps !== plan.stepCount) issues.push(`stepCount mismatch oracle=${steps} plan=${plan.stepCount}`);
  if (plan.scheduledMinutes > plan.budgetMinutes) issues.push('over budget');
  if (steps > 500) issues.push('step cap exceeded');
  // Every trace item exactly one row (except optional rows share objective).
  const rowIds = new Set(plan.rows.map((r) => r.objectiveId));
  for (const item of plan.trace) if (!rowIds.has(item.objectiveId)) issues.push(`trace item without row ${item.objectiveId}`);
  // Scheduled order respects predecessors (mapped): predecessor must be accepted or earlier scheduled.
  const scheduledIndex = new Map(plan.scheduledRequired.map((b, i) => [b.objectiveId, i]));
  const statusById = new Map(plan.rows.map((r) => [r.objectiveId, r.status]));
  for (const item of plan.trace) {
    const idx = scheduledIndex.get(item.objectiveId);
    if (idx === undefined) continue;
    for (const pred of item.predecessorIds) {
      const predStatus = statusById.get(pred);
      if (predStatus === undefined) continue; // accepted-cut ancestors not in trace rows
      const predIdx = scheduledIndex.get(pred);
      if (predStatus === 'SCHEDULED_REQUIRED' && predIdx !== undefined && predIdx >= idx) {
        issues.push(`order violation ${pred} before ${item.objectiveId}`);
      }
      if (predStatus !== 'SCHEDULED_REQUIRED' && predStatus !== 'ACCEPTED_WITH_REASON' && plan.mode === 'MAPPED') {
        // Only a violation if predecessor appears in trace as a blocking obligation;
        // accepted predecessors are fine, others would have blocked scheduling.
        if (plan.trace.some((t) => t.objectiveId === pred)) issues.push(`blocked predecessor scheduled ${item.objectiveId} after ${pred}:${predStatus}`);
      }
    }
  }
  if (plan.outcome === 'COMPLETE' && plan.scheduledRequired.length === 0) issues.push('COMPLETE with no scheduled blocks');
  if (plan.outcome === 'COMPLETE_EMPTY' && plan.scheduledRequired.length > 0) issues.push('COMPLETE_EMPTY with scheduled blocks');
  if (plan.outcome === 'INVALID' && plan.scheduledRequired.length > 0) issues.push('INVALID with scheduled blocks');
  return issues;
}
