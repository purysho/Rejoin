import { cmpId, sortIds } from '../model/ids.js';
import type { Disposition, Lesson, Objective, PlanningRequest, TraceState } from '../model/schemas.js';
import { compareObjectives, type ValidatedGraph } from '../map/validate.js';

export interface TraceItem {
  objectiveId: string;
  objectiveRevision: number;
  neededForTargetIds: string[];
  witnessPaths: Record<string, string[]>; // targetId -> [objectiveId ... targetId]
  state: TraceState;
  source: 'EXPLICIT_NEED' | 'ABSENCE' | 'DIRECT' | 'ACCEPTED' | 'DEFER' | 'UNKNOWN';
  causes: string[];
  predecessorIds: string[];
}

export interface TraceResult {
  items: Map<string, TraceItem>;
  /** Objectives encountered only behind an accepted cut (for conflict detection). */
  behindCutIds: string[];
  rawClosureIds: string[];
  /** Target setup issues: target with no recorded prerequisites and no confirmation. */
  unconfirmedNoPrereqTargetIds: string[];
  invalid?: { code: string; message: string };
}

function dispositionMap(req: PlanningRequest): Map<string, Disposition> {
  const m = new Map<string, Disposition>();
  for (const d of req.dispositions) m.set(d.objectiveId, d);
  return m;
}

/**
 * Normative scoped-cut trace (§6.3). Mapped: BFS from each target backwards,
 * cutting at ACCEPTED nodes for that target only. Direct: no graph traversal.
 */
export function computeTrace(
  req: PlanningRequest,
  graph: ValidatedGraph,
  objectives: Map<string, Objective>,
  lessons: Map<string, Lesson>,
): TraceResult {
  const items = new Map<string, TraceItem>();
  const rawClosure = new Set<string>();
  const behindCut = new Set<string>();
  const unconfirmed: string[] = [];
  const dispositions = dispositionMap(req);
  const targetSet = new Set(req.targetObjectiveIds);
  const missedLessons = new Set(req.missedLessonIds);
  const explicitNeed = new Set(req.explicitNeedObjectiveIds);

  const classify = (obj: Objective, sourceHint: TraceItem['source']): { state: TraceState; source: TraceItem['source']; causes: string[] } => {
    const disp = dispositions.get(obj.id);
    const lesson = lessons.get(obj.lessonId);
    const taught = lesson?.instructionState === 'TAUGHT';
    if (disp?.status === 'ACCEPTED_FOR_THIS_PLAN') {
      return { state: 'ACCEPTED', source: 'ACCEPTED', causes: ['ACCEPTED_FOR_THIS_PLAN'] };
    }
    if (disp?.status === 'DEFER_TO_HUMAN') {
      return { state: 'DEFER_HUMAN', source: 'DEFER', causes: ['DEFER_TO_HUMAN'] };
    }
    if (!taught) {
      return { state: 'UNAVAILABLE', source: sourceHint, causes: ['NOT_TAUGHT'] };
    }
    if (disp?.status === 'NEED_CONFIRMED' || explicitNeed.has(obj.id)) {
      return { state: 'DEFINITE_NEED', source: 'EXPLICIT_NEED', causes: ['NEED_CONFIRMED'] };
    }
    if (lesson && missedLessons.has(lesson.id)) {
      return { state: 'DEFINITE_NEED', source: 'ABSENCE', causes: ['MISSED_LESSON'] };
    }
    return { state: 'CONFIRM_NEED', source: 'UNKNOWN', causes: ['UNKNOWN_NEED'] };
  };

  if (req.mode === 'DIRECT') {
    // D = essentials of missed TAUGHT lessons + explicitNeed. No graph claims.
    for (const lesson of lessons.values()) {
      if (!missedLessons.has(lesson.id)) continue;
      if (lesson.instructionState !== 'TAUGHT') continue;
      for (const objId of lesson.objectiveIds) {
        const obj = objectives.get(objId);
        if (!obj) continue;
        const isEssential = obj.importance === 'ESSENTIAL';
        const isExplicit = explicitNeed.has(obj.id);
        if (!isEssential && !isExplicit) continue;
        const c = classify(obj, 'DIRECT');
        const disp = dispositions.get(obj.id);
        const state: TraceState = disp?.status === 'NEED_CONFIRMED' ? 'DEFINITE_NEED' : c.state;
        items.set(obj.id, {
          objectiveId: obj.id,
          objectiveRevision: obj.revision,
          neededForTargetIds: [],
          witnessPaths: {},
          state,
          source: isExplicit && obj.importance === 'OPTIONAL' ? 'DIRECT' : c.source,
          causes: [...c.causes, ...(isExplicit && obj.importance === 'OPTIONAL' ? ['EXPLICIT_OPTIONAL_PROMOTED'] : [])],
          predecessorIds: [],
        });
        rawClosure.add(obj.id);
      }
    }
    // Explicit needs outside missed lessons still count (gap beyond missed list).
    for (const id of explicitNeed) {
      if (items.has(id)) continue;
      const obj = objectives.get(id);
      if (!obj) continue;
      const c = classify(obj, 'DIRECT');
      items.set(obj.id, {
        objectiveId: obj.id, objectiveRevision: obj.revision, neededForTargetIds: [], witnessPaths: {},
        state: c.state === 'CONFIRM_NEED' ? 'DEFINITE_NEED' : c.state,
        source: 'EXPLICIT_NEED', causes: ['NEED_CONFIRMED'], predecessorIds: [],
      });
      rawClosure.add(obj.id);
    }
    return { items, behindCutIds: [], rawClosureIds: sortIds(rawClosure), unconfirmedNoPrereqTargetIds: [] };
  }

  // MAPPED — per-target reverse BFS with accepted cuts.
  const noPrereqConfirmed = new Set(req.targetNoPrereqConfirmedIds);
  for (const targetId of req.targetObjectiveIds) {
    const incomingEdges = graph.incoming.get(targetId) ?? [];
    if (incomingEdges.length === 0 && !noPrereqConfirmed.has(targetId)) {
      unconfirmed.push(targetId);
    }
  }

  interface Visit { id: string; path: string[] }
  for (const targetId of [...req.targetObjectiveIds].sort(cmpId)) {
    const queue: Visit[] = [{ id: targetId, path: [targetId] }];
    const seen = new Set<string>([targetId]);
    void queue;
    // BFS layers by path length using a simple queue of visits.
    const visits: Visit[] = [{ id: targetId, path: [targetId] }];
    let head = 0;
    while (head < visits.length) {
      const current = visits[head++]!;
      const incomingEdges = [...(graph.incoming.get(current.id) ?? [])]
        .sort((a, b) => {
          const oa = objectives.get(a.fromObjectiveId); const ob = objectives.get(b.fromObjectiveId);
          if (oa && ob) {
            const c = compareObjectives(oa, ob, graph.lessonById);
            if (c !== 0) return c;
          }
          return cmpId(a.id, b.id);
        });
      for (const e of incomingEdges) {
        const predId = e.fromObjectiveId;
        rawClosure.add(predId);
        const path = [predId, ...current.path];
        if (seen.has(predId)) {
          // Still record witness if first time for this target is via shorter/equal path:
          // BFS order guarantees first visit is shortest; keep existing.
          continue;
        }
        seen.add(predId);
        const predObj = objectives.get(predId);
        if (!predObj) continue;
        const disp = dispositions.get(predId);
        const isTargetItself = targetSet.has(predId) && predId !== targetId;
        const acceptedHere = disp?.status === 'ACCEPTED_FOR_THIS_PLAN' && !isTargetItself;
        // Record/update item for this target.
        let item = items.get(predId);
        if (!item) {
          item = {
            objectiveId: predId, objectiveRevision: predObj.revision,
            neededForTargetIds: [], witnessPaths: {}, state: 'CONFIRM_NEED', source: 'UNKNOWN',
            causes: [], predecessorIds: [],
          };
          items.set(predId, item);
        }
        if (!item.neededForTargetIds.includes(targetId)) item.neededForTargetIds.push(targetId);
        item.witnessPaths[targetId] = path;
        if (acceptedHere) {
          // Cut: do not traverse through this node for THIS target. Record its
          // reachable ancestors (raw only) so NEED-behind-cut conflicts surface.
          const stack = [predId];
          const localSeen = new Set<string>([predId]);
          while (stack.length) {
            const cur = stack.pop()!;
            for (const pe of graph.incoming.get(cur) ?? []) {
              rawClosure.add(pe.fromObjectiveId);
              if (!localSeen.has(pe.fromObjectiveId)) {
                localSeen.add(pe.fromObjectiveId);
                behindCut.add(pe.fromObjectiveId);
                stack.push(pe.fromObjectiveId);
              }
            }
          }
          continue;
        }
        visits.push({ id: predId, path });
      }
    }
  }

  // Final classification + predecessor lists (from effective graph).
  for (const item of items.values()) {
    const obj = objectives.get(item.objectiveId)!;
    const c = classify(obj, item.source);
    item.state = c.state;
    item.source = c.source;
    item.causes = c.causes;
    item.predecessorIds = sortIds((graph.incoming.get(obj.id) ?? []).map((e) => e.fromObjectiveId));
    item.neededForTargetIds.sort(cmpId);
  }

  // A target that is also an ancestor of another target becomes an obligation
  // only if taught and not excluded (covered above via closure); upcoming
  // untaught targets classify UNAVAILABLE.

  return {
    items,
    behindCutIds: sortIds(behindCut),
    rawClosureIds: sortIds(rawClosure),
    unconfirmedNoPrereqTargetIds: unconfirmed.sort(cmpId),
  };
}
