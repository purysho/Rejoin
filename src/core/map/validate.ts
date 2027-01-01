import { cmpId } from '../model/ids.js';
import type { Edge, Lesson, Objective } from '../model/schemas.js';

export interface GraphIssue {
  code: string;
  message: string;
  edgeId?: string;
  objectiveId?: string;
  witness?: string[];
}

export interface ValidatedGraph {
  ok: boolean;
  issues: GraphIssue[];
  /** Sorted nodes for deterministic traversal: lessonOrdinal, objectiveOrder, id. */
  orderedObjectiveIds: string[];
  incoming: Map<string, Edge[]>;
  outgoing: Map<string, Edge[]>;
  byId: Map<string, Objective>;
  lessonById: Map<string, Lesson>;
}

function objectiveOrderKey(o: Objective, lessonById: Map<string, Lesson>): [number, number, string] {
  const lesson = lessonById.get(o.lessonId);
  return [lesson?.ordinal ?? 0, o.order, o.id];
}

export function compareObjectives(a: Objective, b: Objective, lessonById: Map<string, Lesson>): number {
  const ka = objectiveOrderKey(a, lessonById);
  const kb = objectiveOrderKey(b, lessonById);
  if (ka[0] !== kb[0]) return ka[0] - kb[0];
  if (ka[1] !== kb[1]) return ka[1] - kb[1];
  return cmpId(ka[2], kb[2]);
}

/** Deterministic DFS cycle witness (ordered nodes, ordered neighbours). */
export function findCycleWitness(
  objectiveIds: string[],
  outgoing: Map<string, Edge[]>,
  compare: (a: string, b: string) => number,
): string[] | null {
  const color = new Map<string, number>(); // 0 unvisited, 1 in-stack, 2 done
  const stack: string[] = [];
  let witness: string[] | null = null;
  const visit = (id: string): void => {
    if (witness) return;
    color.set(id, 1);
    stack.push(id);
    const edges = [...(outgoing.get(id) ?? [])].sort((x, y) => compare(x.toObjectiveId, y.toObjectiveId) || cmpId(x.id, y.id));
    for (const e of edges) {
      const next = e.toObjectiveId;
      const c = color.get(next) ?? 0;
      if (c === 1) {
        const start = stack.indexOf(next);
        witness = [...stack.slice(start), next];
        return;
      }
      if (c === 0) visit(next);
      if (witness) return;
    }
    stack.pop();
    color.set(id, 2);
  };
  for (const id of [...objectiveIds].sort(compare)) {
    if ((color.get(id) ?? 0) === 0) visit(id);
    if (witness) break;
  }
  return witness;
}

/**
 * Validate the production graph (§6.1). Draft/incomplete graphs are shown with
 * issues; mapped planning requires ok=true.
 */
export function validateGraph(
  objectives: Objective[],
  lessons: Lesson[],
  edges: Edge[],
  opts: { requireApproved?: boolean } = {},
): ValidatedGraph {
  const requireApproved = opts.requireApproved ?? true;
  const issues: GraphIssue[] = [];
  const byId = new Map(objectives.map((o) => [o.id, o]));
  const lessonById = new Map(lessons.map((l) => [l.id, l]));
  const incoming = new Map<string, Edge[]>();
  const outgoing = new Map<string, Edge[]>();
  for (const o of objectives) { incoming.set(o.id, []); outgoing.set(o.id, []); }

  const seenPairs = new Set<string>();
  for (const e of edges) {
    const from = byId.get(e.fromObjectiveId);
    const to = byId.get(e.toObjectiveId);
    if (!from || !to) {
      issues.push({ code: 'GRAPH_ORPHAN', message: 'Edge refers to a missing objective.', edgeId: e.id });
      continue;
    }
    if (from.projectId !== to.projectId) {
      // Cross-project edges cannot occur within a single snapshot; guard anyway.
      issues.push({ code: 'GRAPH_ORPHAN', message: 'Edge crosses projects.', edgeId: e.id });
      continue;
    }
    if (e.fromObjectiveId === e.toObjectiveId) {
      issues.push({ code: 'GRAPH_SELF', message: 'An objective cannot depend on itself.', edgeId: e.id, objectiveId: e.id });
      continue;
    }
    const pair = `${e.fromObjectiveId}->${e.toObjectiveId}`;
    if (seenPairs.has(pair)) {
      issues.push({ code: 'GRAPH_DUP', message: 'Duplicate prerequisite edge.', edgeId: e.id });
      continue;
    }
    seenPairs.add(pair);

    // Chronology: fromOrdinal < toOrdinal, or same lesson with earlier order.
    const fromLesson = lessonById.get(from.lessonId);
    const toLesson = lessonById.get(to.lessonId);
    if (fromLesson && toLesson) {
      const okOrder = fromLesson.ordinal < toLesson.ordinal ||
        (fromLesson.id === toLesson.id && from.order < to.order);
      if (!okOrder) {
        issues.push({ code: 'GRAPH_ORDER', message: 'Prerequisite must come earlier in the lesson sequence.', edgeId: e.id });
        continue;
      }
    }

    if (requireApproved) {
      const approved = e.approvedEdgeRevision !== null &&
        e.approvedEdgeRevision === e.revision &&
        e.approvedFromRevision === from.revision &&
        e.approvedToRevision === to.revision &&
        from.approvedRevision === from.revision &&
        to.approvedRevision === to.revision;
      if (!approved) {
        issues.push({ code: 'GRAPH_UNAPPROVED', message: 'Edge or endpoint is not approved at its current revision.', edgeId: e.id });
        continue;
      }
    }
    incoming.get(to.id)!.push(e);
    outgoing.get(from.id)!.push(e);
  }
  for (const list of incoming.values()) list.sort((a, b) => cmpId(a.fromObjectiveId, b.fromObjectiveId) || cmpId(a.id, b.id));
  for (const list of outgoing.values()) list.sort((a, b) => cmpId(a.toObjectiveId, b.toObjectiveId) || cmpId(a.id, b.id));

  const compare = (a: string, b: string): number => {
    const oa = byId.get(a); const ob = byId.get(b);
    if (!oa || !ob) return cmpId(a, b);
    return compareObjectives(oa, ob, lessonById);
  };
  const orderedObjectiveIds = objectives.map((o) => o.id).sort(compare);
  const witness = findCycleWitness(orderedObjectiveIds, outgoing, compare);
  if (witness) {
    issues.push({ code: 'GRAPH_CYCLE', message: 'The prerequisite graph contains a cycle.', witness });
  }

  return { ok: issues.length === 0, issues, orderedObjectiveIds, incoming, outgoing, byId, lessonById };
}

export function isEdgeApproved(e: Edge, from: Objective, to: Objective): boolean {
  return e.approvedEdgeRevision === e.revision &&
    e.approvedFromRevision === from.revision &&
    e.approvedToRevision === to.revision &&
    from.approvedRevision === from.revision &&
    to.approvedRevision === to.revision;
}
