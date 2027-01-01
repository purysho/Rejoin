import { newId } from '../core/model/ids.js';
import { nowIso } from '../core/model/time.js';
import type { ProjectSnapshot } from '../storage/adapter.js';
import type { Project } from '../core/model/schemas.js';

export const DEMO_SLUGS = ['maths-demo', 'history-demo', 'science-demo', 'english-demo'] as const;

export function isDemoProjectId(id: string): boolean {
  return (DEMO_SLUGS as readonly string[]).includes(id);
}

export function blankProject(title: string, description = '', locale: Project['locale'] = 'en-GB'): ProjectSnapshot {
  const clean = title.trim();
  if (!clean) throw new Error('Give the project a title first.');
  const now = nowIso();
  const project: Project = {
    id: `proj-${newId().slice(0, 12)}`, title: clean.slice(0, 120), description: description.trim().slice(0, 880),
    locale, createdAt: now, updatedAt: now, revision: 1,
    lessonIds: [], sourceIds: [], objectiveIds: [], edgeIds: [], recipeIds: [], archived: false,
  };
  return { project, sources: [], sourceUnits: [], excerpts: [], teacherTexts: [], lessons: [], objectives: [], edges: [], recipes: [], checks: [] };
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Deep-copy a snapshot under a fresh project id, remapping every project-prefixed id and cross-reference. */
export function duplicateSnapshot(source: ProjectSnapshot, title?: string): ProjectSnapshot {
  const now = nowIso();
  const old = source.project as Project;
  const newIdValue = `proj-${newId().slice(0, 12)}`;
  const text = JSON.stringify(source);
  // Exact-string remap of the old project id prefix (all child ids are `${projectId}-…` by construction).
  const remapped = text.split(old.id).join(newIdValue);
  const snap = JSON.parse(remapped) as ProjectSnapshot;
  const p = snap.project as Project;
  p.id = newIdValue;
  p.title = (title?.trim() || `${old.title} (copy)`).slice(0, 120);
  p.createdAt = now; p.updatedAt = now; p.revision = 1; p.archived = false;
  return snap;
}

export function cloneSnapshot(snap: ProjectSnapshot): ProjectSnapshot {
  return clone(snap);
}
