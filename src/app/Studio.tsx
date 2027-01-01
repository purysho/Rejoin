import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectSnapshot } from '../storage/adapter.js';
import { IndexedDbAdapter } from '../storage/indexed-db.js';
import { buildDemoSnapshots } from '../content/demo.js';
import { extractFromBytes, extractFromPaste } from '../core/extract/extract.js';
import { validateExcerptSpan } from '../core/extract/excerpt.js';
import { sha256Hex } from '../core/model/hash.js';
import { newId } from '../core/model/ids.js';
import { nowIso } from '../core/model/time.js';
import { validateGraph } from '../core/map/validate.js';
import { computePlan, type PlannerInputs, type RecoveryPlan } from '../core/recover/planner.js';
import { buildPack, validatePackShape, type StudentPack } from '../core/recover/pack.js';
import { parseAndVerifyResult, classifyImport, type StudentResult } from '../core/reconnect/reconnect.js';
import { parseAliasCsv, createBackup, parseBackup } from '../storage/backup.js';
import { StudentPlayer, downloadText } from '../student/player.js';
import { duplicateSnapshot, isDemoProjectId } from '../content/projects.js';
import { approveCheck, approveRecipe, makeCheck, makeLesson, makeObjective, makeRecipe, type NewCheckInput } from '../content/create.js';
import { STANDALONE_BUNDLE } from '../student/standaloneBundle.js';
import type {
  ApprovedExcerpt, Check, Disposition, Edge, Lesson, Objective, PlanningRequest, Project, Recipe, Source, SourceUnit, Step, TeacherText,
} from '../core/model/schemas.js';

let adapterPromise: Promise<IndexedDbAdapter> | null = null;
export function getAdapter(): Promise<IndexedDbAdapter> {
  if (!adapterPromise) {
    adapterPromise = (async () => {
      const a = new IndexedDbAdapter();
      try { await a.init(); } catch { /* fall back below */ }
      return a;
    })();
  }
  return adapterPromise;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export async function ensureDemos(adapter: IndexedDbAdapter): Promise<void> {
  const existing = await adapter.listProjects();
  const ids = new Set(existing.map((p) => p.id));
  for (const snap of await buildDemoSnapshots()) {
    const id = (snap.project as Project).id;
    if (!ids.has(id)) await adapter.putProject(snap, 0);
  }
}

function toSnapshot(s: {
  project: Project; sources: Source[]; sourceUnits: SourceUnit[]; excerpts: ApprovedExcerpt[];
  teacherTexts: TeacherText[]; lessons: Lesson[]; objectives: Objective[]; edges: Edge[];
  recipes: Recipe[]; checks: Check[];
}): ProjectSnapshot {
  return {
    project: s.project, sources: s.sources, sourceUnits: s.sourceUnits, excerpts: s.excerpts,
    teacherTexts: s.teacherTexts, lessons: s.lessons, objectives: s.objectives, edges: s.edges,
    recipes: s.recipes, checks: s.checks,
  };
}

export function Studio({ projectKey }: { projectKey: string }): React.JSX.Element {
  const [adapter, setAdapter] = useState<IndexedDbAdapter | null>(null);
  const [state, setState] = useState<Parameters<typeof toSnapshot>[0] | null>(null);
  const [loadedRev, setLoadedRev] = useState(0);
  const [tab, setTab] = useState<'materials' | 'lessons' | 'plan' | 'evidence'>('materials');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Plan workspace state
  const [mode, setMode] = useState<'DIRECT' | 'MAPPED'>('MAPPED');
  const [missed, setMissed] = useState<string[]>([]);
  const [targets, setTargets] = useState<string[]>([]);
  const [budget, setBudget] = useState(30);
  const [optionalPractice, setOptionalPractice] = useState(false);
  const [dispositions, setDispositions] = useState<Disposition[]>([]);
  const [plan, setPlan] = useState<RecoveryPlan | null>(null);
  const [planStale, setPlanStale] = useState(false);
  const [packJson, setPackJson] = useState<string | null>(null);
  const [packObj, setPackObj] = useState<StudentPack | null>(null);
  const [includeToken, setIncludeToken] = useState(true);
  const [confirmPartial, setConfirmPartial] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [imported, setImported] = useState<Array<{ result: StudentResult; outcome: string }>>([]);
  const [showTeacherGuide, setShowTeacherGuide] = useState(false);
  const undoStack = useRef<NonNullable<typeof state>[]>([]);
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const isDemo = isDemoProjectId(projectKey);
  const readOnly = isDemo;

  useEffect(() => {
    let alive = true;
    void (async () => {
      const a = await getAdapter();
      if (!alive) return;
      setAdapter(a);
      await ensureDemos(a);
      const snap = await a.getProject(projectKey);
      if (!alive) return;
      if (!snap) { setError('Project not found.'); return; }
      const s = {
        project: snap.project as Project, sources: snap.sources as Source[], sourceUnits: snap.sourceUnits as SourceUnit[],
        excerpts: snap.excerpts as ApprovedExcerpt[], teacherTexts: snap.teacherTexts as TeacherText[],
        lessons: snap.lessons as Lesson[], objectives: snap.objectives as Objective[], edges: snap.edges as Edge[],
        recipes: snap.recipes as Recipe[], checks: snap.checks as Check[],
      };
      setState(s);
      setLoadedRev(s.project.revision);
      const planned = s.objectives.find((o) => s.lessons.find((l) => l.id === o.lessonId)?.instructionState === 'PLANNED');
      if (planned) setTargets([planned.id]);
      setMissed(s.lessons.filter((l) => l.instructionState === 'TAUGHT').map((l) => l.id));
      if (a.listReviews) {
        const rs = await a.listReviews(projectKey);
        if (alive) setReviews(rs.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null));
      }
    })();
    return () => { alive = false; };
  }, [projectKey]);

  const save = useCallback(async (next: typeof state): Promise<boolean> => {
    if (!adapter || !next) return false;
    const rev = next.project.revision + 1;
    const out = clone(next);
    out.project.revision = rev;
    out.project.updatedAt = nowIso();
    const r = await adapter.putProject(toSnapshot(out), loadedRev);
    if (r === 'conflict') { setError('Save conflict: another tab changed this project. Reload the page before saving again.'); return false; }
    setLoadedRev(rev);
    setState(out);
    setPlanStale(true);
    setError(null);
    return true;
  }, [adapter, loadedRev]);

  const mutate = useCallback(async (fn: (s: NonNullable<typeof state>) => void, msg?: string): Promise<void> => {
    if (!state) return;
    if (isDemoProjectId(state.project.id)) { setError('Demo templates are read-only. Create an editable copy to make changes.'); return; }
    undoStack.current = [...undoStack.current.slice(-9), clone(state)];
    const next = clone(state);
    fn(next);
    if (await save(next) && msg) setMessage(msg);
  }, [state, save]);

  const undoLast = useCallback(async (): Promise<void> => {
    const prev = undoStack.current[undoStack.current.length - 1];
    if (!prev || !adapter) return;
    undoStack.current = undoStack.current.slice(0, -1);
    const restored = clone(prev);
    restored.project.revision = loadedRev;
    if (await save(restored)) setMessage('Undone. The previous version was restored as a new revision.');
  }, [adapter, loadedRev, save]);

  const persistReview = useCallback(async (kind: string, payload: Record<string, unknown>): Promise<void> => {
    if (!adapter || !state) return;
    const review = { id: `rev-${newId().slice(0, 10)}`, projectId: state.project.id, kind, at: nowIso(), ...payload };
    if (adapter.putReview) await adapter.putReview(state.project.id, review.id, review);
    else await adapter.setSetting(`review:${review.id}`, JSON.stringify(review));
    setReviews((rs) => [...rs, review]);
  }, [adapter, state]);

  const createEditableCopy = useCallback(async (): Promise<void> => {
    if (!adapter || !state) return;
    const existing = await adapter.listProjects();
    void existing;
    const copy = duplicateSnapshot(toSnapshot(state));
    const r = await adapter.putProject(copy, 0);
    if (r === 'conflict') { setError('Could not create the copy (a project with that ID already exists). Try again.'); return; }
    const newIdValue = (copy.project as Project).id;
    window.location.hash = `#/project/${newIdValue}`;
    setMessage('Editable copy created.');
  }, [adapter, state]);

  const graph = useMemo(() => state ? validateGraph(state.objectives, state.lessons, state.edges) : null, [state]);
  const fingerprint = useMemo(() => targets.slice().sort().join('+') + '|' + mode, [targets, mode]);

  const plannerInputs = useCallback((s: NonNullable<typeof state>): PlannerInputs => ({
    objectives: new Map(s.objectives.map((o) => [o.id, o])),
    lessons: new Map(s.lessons.map((l) => [l.id, l])),
    recipes: new Map(s.recipes.map((r) => [r.id, r])),
    graph: validateGraph(s.objectives, s.lessons, s.edges),
    recipeContentHash: new Map(),
    approvedExcerptIds: new Set(s.excerpts.filter((e) => e.approved).map((e) => e.id)),
    approvedTeacherTextIds: new Set(s.teacherTexts.filter((t) => t.approved).map((t) => t.id)),
  }), []);

  const runPlan = useCallback(async (): Promise<void> => {
    if (!state) return;
    const req: PlanningRequest = {
      id: `req-${newId().slice(0, 8)}`, projectId: state.project.id, projectRevision: state.project.revision,
      mode, targetObjectiveIds: mode === 'MAPPED' ? targets : [], missedLessonIds: missed,
      explicitNeedObjectiveIds: [], dispositions, targetNoPrereqConfirmedIds: [],
      budgetMinutes: budget, optionalPractice, locale: state.project.locale,
      contentHash: '0'.repeat(64), revision: 1, modifiedAt: nowIso(),
    };
    const p = await computePlan(req, plannerInputs(state));
    setPlan(p);
    setPlanStale(false);
    setPackJson(null); setPackObj(null);
    setMessage(`Plan: ${p.outcome} · scheduled ${p.scheduledMinutes} of ${p.budgetMinutes} minutes.`);
  }, [state, mode, targets, missed, dispositions, budget, optionalPractice, plannerInputs]);

  const exportPack = useCallback(async (kind: 'PACK' | 'SUPPORT_NOTE'): Promise<void> => {
    if (!state || !plan) return;
    if (plan.outcome === 'INVALID') { setError('Cannot export an invalid plan. Fix the issues above.'); return; }
    if (kind === 'PACK' && plan.outcome === 'PARTIAL' && !confirmPartial) { setError('This plan is partial. Tick the partial-plan confirmation first, or export a support note.'); return; }
    if (!confirmPublish) { setError('Please confirm you have permission to share the approved excerpts with pupils.'); return; }
    const optById = new Map<string, Step>();
    for (const r of state.recipes) for (const st of r.optionalSteps) optById.set(st.id, st);
    try {
      const { pack } = await buildPack({
        plan, title: plan.outcome === 'COMPLETE_EMPTY' ? `${state.project.title} — support note` : state.project.title,
        locale: state.project.locale,
        excerpts: new Map(state.excerpts.filter((e) => e.approved).map((e) => [e.id, e])),
        teacherTexts: new Map(state.teacherTexts.filter((t) => t.approved).map((t) => [t.id, t])),
        checks: new Map(state.checks.map((c) => [c.id, c])),
        optionalStepsById: optById, includeToken, exportKind: kind === 'SUPPORT_NOTE' || plan.outcome === 'COMPLETE_EMPTY' ? 'SUPPORT_NOTE' : 'PACK',
      });
      const issues = validatePackShape(pack);
      if (issues.length) { setError(`Pack issues: ${issues.join('; ')}`); return; }
      const json = JSON.stringify(pack, null, 2);
      setPackObj(pack); setPackJson(json);
      await adapter?.putPack(`pack-${state.project.id}-${pack.packId}`, JSON.stringify(pack));
      setMessage(kind === 'SUPPORT_NOTE' ? 'Support note ready.' : 'Pupil pack ready.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed.');
    }
  }, [state, plan, confirmPartial, confirmPublish, includeToken, adapter]);

  const importMaterial = useCallback(async (files: FileList | null, pasteText?: string): Promise<void> => {
    if (!state) return;
    if (isDemoProjectId(state.project.id)) { setError('Demo templates are read-only. Create an editable copy to import material.'); return; }
    setError(null);
    const now = nowIso();
    const process = async (name: string, bytes: Uint8Array, kindHint: 'TEXT' | 'PDF' | 'PPTX' | 'PASTE'): Promise<void> => {
      const outcome = kindHint === 'PASTE'
        ? await extractFromPaste(new TextDecoder().decode(bytes))
        : await extractFromBytes({ name, bytes });
      if (!outcome.ok && outcome.units.length === 0) {
        setError(`Could not read “${outcome.displayName}”: ${outcome.errorCode ?? 'parse failed'}. Nothing was changed. Paste the text instead if you can.`);
        return;
      }
      const sourceId = `${state.project.id}-src-${newId().slice(0, 8)}`;
      const units: SourceUnit[] = [];
      for (let i = 0; i < outcome.units.length; i++) {
        const u = outcome.units[i]!;
        units.push({
          id: `${sourceId}-u${i}`, sourceId, sourceVersion: 1, order: i, label: u.label, kind: u.kind,
          text: u.text, textSha256: await sha256Hex(new TextEncoder().encode(u.text)),
          warnings: u.warnings, selectable: u.selectable, ...(u.hidden !== undefined ? { hidden: u.hidden } : {}),
        });
      }
      const source: Source = {
        id: sourceId, projectId: state.project.id, version: 1, kind: outcome.kind,
        displayName: outcome.displayName, rawSha256: outcome.rawSha256, byteLength: bytes.length,
        parserId: outcome.parserId, parserVersion: outcome.parserVersion,
        parseStatus: outcome.ok ? 'SUCCESS' : 'PARTIAL', unitIds: units.map((u) => u.id),
        warningCodes: outcome.warningCodes, rawRetained: false, importedAt: now, revision: 1, modifiedAt: now,
      };
      await mutate((s) => {
        s.sources.push(source);
        s.sourceUnits.push(...units);
        s.project.sourceIds = [...new Set([...s.project.sourceIds, sourceId])];
      }, `Imported “${outcome.displayName}” (${units.length} unit${units.length === 1 ? '' : 's'}). Review the text, then approve excerpts.`);
    };
    if (pasteText !== undefined) {
      await process('Pasted text', new TextEncoder().encode(pasteText), 'PASTE');
      return;
    }
    if (!files || files.length === 0) return;
    for (const f of Array.from(files)) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const hint = f.name.toLowerCase().endsWith('.pdf') ? 'PDF' : f.name.toLowerCase().endsWith('.pptx') ? 'PPTX' : 'TEXT';
      await process(f.name, bytes, hint);
    }
  }, [state, mutate]);

  const approveExcerpt = useCallback(async (unit: SourceUnit, start: number, end: number, label: string): Promise<void> => {
    if (!state) return;
    if (isDemoProjectId(state.project.id)) { setError('Demo templates are read-only. Create an editable copy to approve excerpts.'); return; }
    const v = validateExcerptSpan(unit.text, start, end);
    if (!v.ok) { setError(`That selection is not valid (${v.code}). Choose boundaries that do not split a character.`); return; }
    const source = state.sources.find((s) => s.id === unit.sourceId);
    if (!source) { setError('Source not found.'); return; }
    const ex: ApprovedExcerpt = {
      id: `${state.project.id}-ex-${newId().slice(0, 8)}`, revision: 1, projectId: state.project.id,
      sourceId: source.id, sourceVersion: source.version, sourceRawSha256: source.rawSha256,
      unitId: unit.id, unitTextSha256: unit.textSha256, start, end, excerptText: v.excerptText,
      publicSourceLabel: label || source.displayName, approved: true, reviewedWarningCodes: unit.warnings,
      approvedAt: nowIso(), purpose: 'EXPLANATION', modifiedAt: nowIso(),
    };
    await mutate((s) => { s.excerpts.push(ex); }, 'Excerpt approved. It can now be used in steps.');
  }, [state, mutate]);

  const importResultFile = useCallback(async (f: File | null): Promise<void> => {
    if (!f || !packObj) return;
    setError(null);
    const text = await f.text();
    const parsed = await parseAndVerifyResult(text);
    if (!parsed.ok) { setError(`Result file rejected: ${parsed.issues.join('; ')}`); return; }
    const outcome = classifyImport(parsed.result, packObj, imported.map((i) => i.result));
    if (outcome.status === 'IMPORTED') {
      setImported((prev) => [...prev, { result: parsed.result, outcome: 'Imported as observations — no auto-acceptance. Review each item below.' }]);
      setMessage('Result imported as observations. Review them; nothing is marked as mastered automatically.');
    } else if (outcome.status === 'DUPLICATE') {
      setMessage('Duplicate result file — nothing changed.');
    } else if (outcome.status === 'SAME_OBSERVATIONS') {
      setMessage('A different file with the same observations was already imported.');
    } else if (outcome.status === 'CONFLICT') {
      setError('Conflict: a result with this ID but different contents was already imported. The original is unchanged — ask the pupil to re-send, or compare manually.');
    } else if (outcome.status === 'UNKNOWN_PACK') {
      setError('Unknown pack: export this pupil’s pack first, then import against it.');
    } else {
      setError(`Quarantined: ${outcome.issues.join('; ')}`);
    }
  }, [packObj, imported]);

  if (!state) return <p role="status"><span className="spinner" aria-hidden="true" />Loading project… {error && <span className="danger-box" role="alert">{error}</span>}</p>;
  const p = state.project;
  const taughtLessons = state.lessons.filter((l) => l.instructionState === 'TAUGHT');

  return (
    <div>
      <p className="eyebrow">Teacher studio</p>
      <h1>{p.title}</h1>
      <p className="hint">Revision {p.revision} · {state.sources.length} source(s) · {state.lessons.length} lesson(s) · {state.objectives.length} objective(s){p.archived ? ' · archived' : ''}</p>
      {readOnly && (
        <div className="issue" role="status">
          <strong>Demo template — read-only.</strong> Demo content is illustrative and cannot be changed here.
          <p style={{ marginBottom: 0 }}><button type="button" onClick={() => void createEditableCopy()}>Create editable copy</button></p>
        </div>
      )}
      {!readOnly && (
        <div className="card" style={{ padding: '12px 16px' }}>
          <ProjectMetaEditor title={p.title} description={p.description} archived={p.archived}
            onRename={(title, description) => void mutate((s) => { s.project.title = title; s.project.description = description; s.project.updatedAt = nowIso(); }, 'Project details saved.')}
            onArchive={(archived) => void mutate((s) => { s.project.archived = archived; }, archived ? 'Project archived. It stays in your library under “Show archived”.' : 'Project unarchived.')} />
          <p style={{ marginBottom: 0 }}>
            <button type="button" className="secondary" disabled={undoStack.current.length === 0} onClick={() => void undoLast()}>Undo last change</button>
          </p>
        </div>
      )}
      <div className="tabs" role="tablist" aria-label="Project sections">
        {(['materials', 'lessons', 'plan', 'evidence'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? '' : 'secondary'} onClick={() => setTab(t)}>
            {t === 'materials' ? 'Materials' : t === 'lessons' ? 'Lessons & objectives' : t === 'plan' ? 'Plan & pack' : 'Evidence'}
          </button>
        ))}
      </div>
      {message && <div className="success-box" role="status">{message}</div>}
      {error && <div className="danger-box" role="alert">{error}</div>}
      {planStale && <div className="issue">Project changed since the last plan — recompute before exporting.</div>}

      {tab === 'materials' && (
        <section aria-label="Materials">
          {readOnly && <div className="card"><p className="hint">This demo template is read-only — use “Create editable copy” above to import your own material.</p></div>}
          {!readOnly && (<div className="card">
            <h2>Add material</h2>
            <p className="hint">Paste text, or import a UTF-8 text file, PDF with selectable text, or PPTX slides (up to 50&nbsp;MB). Images, diagrams, animations and speaker notes are not captured — always check excerpts against the original. Only import material you have the right to use.</p>
            <label htmlFor="paste-text">Paste text</label>
            <textarea id="paste-text" rows={5} style={{ width: '100%' }} placeholder="Paste the text your pupils saw…" />
            <p><button type="button" onClick={() => {
              const el = document.getElementById('paste-text') as HTMLTextAreaElement | null;
              void importMaterial(null, el?.value ?? '');
            }}>Import pasted text</button>{' '}
            <button type="button" className="secondary" onClick={() => fileRef.current?.click()}>Choose file…</button></p>
            <input ref={fileRef} type="file" accept=".txt,.md,.pdf,.pptx" hidden aria-label="Choose source file"
              onChange={(e) => { void importMaterial(e.target.files); e.target.value = ''; }} />
          </div>)}
          {state.sources.map((src) => (
            <div className="card" key={src.id}>
              <h3>{src.displayName} <span className="badge">{src.kind}</span> <span className="badge">{src.parseStatus}</span></h3>
              <p className="hint">Parser {src.parserId} {src.parserVersion} · SHA-256 {src.rawSha256.slice(0, 12)}…</p>
              {src.warningCodes.length > 0 && <p className="issue">Warnings: {src.warningCodes.join(', ')}</p>}
              {state.sourceUnits.filter((u) => u.sourceId === src.id).map((u) => (
                <UnitReview key={u.id} unit={u} readOnly={readOnly} onApprove={(a, b, label) => void approveExcerpt(u, a, b, label)} />
              ))}
            </div>
          ))}
          <div className="card">
            <h2>Approved excerpts</h2>
            {state.excerpts.length === 0 && <p className="hint">None yet. Approve excerpts above; only approved text can appear in pupil packs.</p>}
            <ul>
              {state.excerpts.map((e) => (
                <li key={e.id}>
                  <strong>{e.publicSourceLabel}</strong> — “{e.excerptText.slice(0, 90)}{e.excerptText.length > 90 ? '…' : ''}”
                  {!readOnly && (<>
                    {' '}<button type="button" className="secondary" onClick={() => void mutate((s) => {
                      const t = s.excerpts.find((x) => x.id === e.id)!;
                      t.approved = !t.approved; t.revision += 1; t.modifiedAt = nowIso();
                      if (!t.approved) {
                        for (const r of s.recipes) {
                          if (r.requiredSteps.some((st) => st.excerptRefs.includes(e.id)) || r.optionalSteps.some((st) => st.excerptRefs.includes(e.id))) {
                            r.approvedRevision = null; r.reviewedAt = null; r.revision += 1; r.modifiedAt = nowIso();
                          }
                        }
                      }
                    }, e.approved ? 'Excerpt unapproved. Recipes using it were unapproved too (they now count as incomplete).' : 'Excerpt re-approved.')}>{e.approved ? 'Unapprove' : 'Approve'}</button>
                    {' '}<button type="button" className="danger" onClick={() => {
                      if (window.confirm('Remove this approved excerpt? Recipes that use it will be unapproved. This cannot be undone without Undo.')) {
                        void mutate((s) => {
                          s.excerpts = s.excerpts.filter((x) => x.id !== e.id);
                          for (const r of s.recipes) {
                            let touched = false;
                            for (const st of [...r.requiredSteps, ...r.optionalSteps]) {
                              if (st.excerptRefs.includes(e.id)) { st.excerptRefs = st.excerptRefs.filter((id) => id !== e.id); touched = true; }
                            }
                            if (touched) { r.approvedRevision = null; r.reviewedAt = null; r.revision += 1; r.modifiedAt = nowIso(); }
                          }
                        }, 'Excerpt removed. Recipes that used it were unapproved.');
                      }
                    }}>Remove</button>
                  </>)}
                </li>
              ))}
            </ul>
          </div>
          <div className="card">
            <h2>Teacher explanations</h2>
            <p className="hint">Add your own explanation text. It is labelled “Teacher explanation” in pupil packs.</p>
            {!readOnly && <AddTeacherText onAdd={async (text) => {
              if (!text.trim()) return;
              const tt: TeacherText = {
                id: `${p.id}-tt-${newId().slice(0, 8)}`, revision: 1, projectId: p.id, text: text.trim(),
                purpose: 'EXPLANATION', relatedExcerptIds: [], attribution: 'Teacher explanation', approvalLabel: 'Teacher explanation',
                approved: true, approvedAt: nowIso(), modifiedAt: nowIso(),
              };
              await mutate((s) => { s.teacherTexts.push(tt); }, 'Teacher explanation saved.');
            }} existing={state.teacherTexts} onEdit={(id, text) => void mutate((s) => {
              const t = s.teacherTexts.find((x) => x.id === id)!;
              t.text = text; t.revision += 1; t.modifiedAt = nowIso(); t.approved = false; t.approvedAt = nowIso();
              for (const r of s.recipes) {
                if (r.requiredSteps.some((st) => st.teacherTextRefs.includes(id)) || r.optionalSteps.some((st) => st.teacherTextRefs.includes(id))) {
                  r.approvedRevision = null; r.reviewedAt = null; r.revision += 1; r.modifiedAt = nowIso();
                }
              }
            }, 'Teacher explanation updated and unapproved. Recipes using it were unapproved too.')}
            onToggleApprove={(id) => void mutate((s) => {
              const t = s.teacherTexts.find((x) => x.id === id)!;
              t.approved = !t.approved; t.revision += 1; t.modifiedAt = nowIso(); t.approvedAt = nowIso();
            })}
            onRemove={(id) => void mutate((s) => {
              s.teacherTexts = s.teacherTexts.filter((x) => x.id !== id);
              for (const r of s.recipes) {
                let touched = false;
                for (const st of [...r.requiredSteps, ...r.optionalSteps]) {
                  if (st.teacherTextRefs.includes(id)) { st.teacherTextRefs = st.teacherTextRefs.filter((x) => x !== id); touched = true; }
                }
                if (touched) { r.approvedRevision = null; r.reviewedAt = null; r.revision += 1; r.modifiedAt = nowIso(); }
              }
            }, 'Teacher explanation removed. Recipes that used it were unapproved.')} />}
            {readOnly && <ul>{state.teacherTexts.map((t) => <li key={t.id}>{t.text.slice(0, 160)}</li>)}</ul>}
          </div>
        </section>
      )}

      {tab === 'lessons' && (
        <section aria-label="Lessons and objectives">
          <div className="card">
            <h2>Lessons &amp; objectives</h2>
            <p className="hint">Edits save immediately (revision {p.revision}). New objectives start unapproved — approve them before mapped plans can use them. Catch-up blocks need an approved explanation (excerpt or teacher text) to be schedulable.</p>
            {!readOnly && <AddLesson existingCount={state.lessons.length} onAdd={(title, st) => {
              try {
                const lesson = makeLesson(p.id, title, state.lessons.length, st);
                void mutate((s) => { s.lessons.push(lesson); s.project.lessonIds.push(lesson.id); }, 'Lesson added.');
              } catch (e) { setError(e instanceof Error ? e.message : 'Could not add lesson.'); }
            }} />}
            {state.lessons.length === 0 && <p className="hint">No lessons yet. Add your first lesson above, then add objectives to it.</p>}
            {state.lessons.slice().sort((a, b) => a.ordinal - b.ordinal).map((l) => {
              const objs = state.objectives.filter((o) => o.lessonId === l.id).sort((x, y) => x.order - y.order);
              return (
              <div key={l.id} style={{ borderTop: '1px solid var(--border)', padding: '10px 0' }}>
                <strong>Lesson {l.ordinal + 1}: {l.title}</strong>{' '}
                <select aria-label={`Instruction state for ${l.title}`} value={l.instructionState} disabled={readOnly}
                  onChange={(e) => void mutate((s) => {
                    const t = s.lessons.find((x) => x.id === l.id)!;
                    t.instructionState = e.target.value as Lesson['instructionState'];
                    t.revision += 1; t.modifiedAt = nowIso();
                  })}>
                  <option value="TAUGHT">Taught</option><option value="PLANNED">Planned (next)</option><option value="DRAFT">Draft</option>
                </select>
                {!readOnly && (<>
                  {' '}<button type="button" className="secondary" disabled={l.ordinal === 0} onClick={() => void mutate((s) => {
                    const t = s.lessons.find((x) => x.id === l.id)!;
                    const other = s.lessons.find((x) => x.ordinal === t.ordinal - 1);
                    if (other) { other.ordinal = t.ordinal; other.revision += 1; other.modifiedAt = nowIso(); }
                    t.ordinal -= 1; t.revision += 1; t.modifiedAt = nowIso();
                  }, 'Lesson moved up.')}>Move up</button>
                  {' '}<button type="button" className="secondary" disabled={l.ordinal >= state.lessons.length - 1} onClick={() => void mutate((s) => {
                    const t = s.lessons.find((x) => x.id === l.id)!;
                    const other = s.lessons.find((x) => x.ordinal === t.ordinal + 1);
                    if (other) { other.ordinal = t.ordinal; other.revision += 1; other.modifiedAt = nowIso(); }
                    t.ordinal += 1; t.revision += 1; t.modifiedAt = nowIso();
                  }, 'Lesson moved down.')}>Move down</button>
                  <span style={{ display: 'inline-block', marginLeft: 8 }}>
                    <RenameInline id={`lt-${l.id}`} label="Rename lesson" value={l.title} onSave={(t) => void mutate((s) => {
                      const x = s.lessons.find((y) => y.id === l.id)!; x.title = t; x.revision += 1; x.modifiedAt = nowIso();
                    }, 'Lesson renamed.')} />
                  </span>
                  {' '}<button type="button" className="danger" onClick={() => {
                    if (window.confirm(`Delete lesson “${l.title}” and its ${objs.length} objective(s)? This also removes their catch-up blocks, checks and prerequisite edges. Use Undo afterwards if you clicked by mistake.`)) {
                      void mutate((s) => {
                        const objIds = new Set(s.objectives.filter((o) => o.lessonId === l.id).map((o) => o.id));
                        const recipeIds = new Set(s.recipes.filter((r) => objIds.has(r.objectiveId)).map((r) => r.id));
                        s.edges = s.edges.filter((e) => !objIds.has(e.fromObjectiveId) && !objIds.has(e.toObjectiveId));
                        s.project.edgeIds = s.project.edgeIds.filter((id) => s.edges.some((e) => e.id === id));
                        s.recipes = s.recipes.filter((r) => !recipeIds.has(r.id));
                        s.project.recipeIds = s.project.recipeIds.filter((id) => !recipeIds.has(id));
                        s.checks = s.checks.filter((c) => !objIds.has(c.objectiveId));
                        s.objectives = s.objectives.filter((o) => !objIds.has(o.id));
                        s.project.objectiveIds = s.project.objectiveIds.filter((id) => !objIds.has(id));
                        s.lessons = s.lessons.filter((x) => x.id !== l.id);
                        s.project.lessonIds = s.project.lessonIds.filter((id) => id !== l.id);
                        const sorted = s.lessons.slice().sort((a, b) => a.ordinal - b.ordinal);
                        sorted.forEach((x, i) => { x.ordinal = i; });
                      }, 'Lesson deleted with its objectives, blocks, checks and edges.');
                    }
                  }}>Delete lesson</button>
                </>)}
                <ul style={{ marginTop: 6 }}>
                  {objs.map((o, oi) => {
                    const recipe = o.primaryRecipeId ? state.recipes.find((r) => r.id === o.primaryRecipeId) : undefined;
                    const objChecks = state.checks.filter((c) => c.objectiveId === o.id);
                    return (
                    <li key={o.id}>
                      <label style={{ display: 'inline' }}>
                        <input type="checkbox" checked={o.importance === 'ESSENTIAL'} disabled={readOnly} aria-label={`Essential: ${o.title}`}
                          onChange={(e) => void mutate((s) => {
                            const t = s.objectives.find((x) => x.id === o.id)!;
                            t.importance = e.target.checked ? 'ESSENTIAL' : 'OPTIONAL';
                            t.revision += 1; t.modifiedAt = nowIso();
                          })} />{' '}
                        {o.title} <span className="hint">({o.pupilLabel})</span>
                      </label>{' '}
                      <span className="badge">{o.importance}</span>
                      <span className="badge">{o.approvedRevision === o.revision ? 'approved' : 'not approved'}</span>
                      {!readOnly && (<>
                        {o.approvedRevision !== o.revision && (
                          <button type="button" className="secondary" onClick={() => void mutate((s) => {
                            const t = s.objectives.find((x) => x.id === o.id)!;
                            t.approvedRevision = t.revision; t.approvedAt = nowIso(); t.modifiedAt = nowIso();
                          })}>Approve objective</button>
                        )}{' '}
                        <button type="button" className="secondary" disabled={oi === 0} onClick={() => void mutate((s) => {
                          const arr = s.objectives.filter((x) => x.lessonId === l.id).sort((a, b) => a.order - b.order);
                          const cur = arr.find((x) => x.id === o.id)!; const prev = arr[oi - 1]!;
                          [cur.order, prev.order] = [prev.order, cur.order];
                          cur.revision += 1; cur.modifiedAt = nowIso(); prev.revision += 1; prev.modifiedAt = nowIso();
                        }, 'Objective moved up.')}>Move up</button>{' '}
                        <button type="button" className="secondary" disabled={oi >= objs.length - 1} onClick={() => void mutate((s) => {
                          const arr = s.objectives.filter((x) => x.lessonId === l.id).sort((a, b) => a.order - b.order);
                          const cur = arr.find((x) => x.id === o.id)!; const nxt = arr[oi + 1]!;
                          [cur.order, nxt.order] = [nxt.order, cur.order];
                          cur.revision += 1; cur.modifiedAt = nowIso(); nxt.revision += 1; nxt.modifiedAt = nowIso();
                        }, 'Objective moved down.')}>Move down</button>{' '}
                        <RenameInline id={`ot-${o.id}`} label={`Rename objective ${o.title}`} value={o.title} onSave={(t) => void mutate((s) => {
                          const x = s.objectives.find((y) => y.id === o.id)!; x.title = t; x.revision += 1; x.modifiedAt = nowIso();
                        }, 'Objective renamed.')} />{' '}
                        <RenameInline id={`op-${o.id}`} label={`Pupil label for ${o.title}`} value={o.pupilLabel} onSave={(t) => void mutate((s) => {
                          const x = s.objectives.find((y) => y.id === o.id)!; x.pupilLabel = t; x.revision += 1; x.modifiedAt = nowIso();
                        }, 'Pupil label saved.')} />{' '}
                        <button type="button" className="danger" onClick={() => {
                          if (window.confirm(`Delete objective “${o.title}”? Its catch-up block, checks and prerequisite edges are removed too.`)) {
                            void mutate((s) => {
                              const recipeId = s.objectives.find((x) => x.id === o.id)?.primaryRecipeId;
                              s.edges = s.edges.filter((e) => e.fromObjectiveId !== o.id && e.toObjectiveId !== o.id);
                              s.project.edgeIds = s.project.edgeIds.filter((id) => s.edges.some((e) => e.id === id));
                              if (recipeId) { s.recipes = s.recipes.filter((r) => r.id !== recipeId); s.project.recipeIds = s.project.recipeIds.filter((id) => id !== recipeId); }
                              s.checks = s.checks.filter((c) => c.objectiveId !== o.id);
                              s.objectives = s.objectives.filter((x) => x.id !== o.id);
                              s.project.objectiveIds = s.project.objectiveIds.filter((id) => id !== o.id);
                              const les = s.lessons.find((x) => x.id === l.id);
                              if (les) { les.objectiveIds = les.objectiveIds.filter((id) => id !== o.id); les.revision += 1; les.modifiedAt = nowIso(); }
                              const rest = s.objectives.filter((x) => x.lessonId === l.id).sort((a, b) => a.order - b.order);
                              rest.forEach((x, i) => { x.order = i; });
                            }, 'Objective deleted.');
                          }
                        }}>Delete objective</button>
                      </>)}
                      {recipe && (
                        <span>
                          <br /><span className="hint">Catch-up block: {recipe.title} {recipe.approvedRevision === recipe.revision ? '(approved)' : '(not approved)'}</span>
                          {!readOnly && (<>
                            {' '}{recipe.approvedRevision !== recipe.revision && (
                              <button type="button" className="secondary" onClick={() => void mutate((s) => {
                                const r = s.recipes.find((x) => x.id === recipe.id)!;
                                Object.assign(r, approveRecipe(r));
                              }, 'Catch-up block approved.')}>Approve block</button>
                            )}
                            {' '}<button type="button" className="secondary" onClick={() => void mutate((s) => {
                              const t = s.objectives.find((x) => x.id === o.id)!;
                              t.primaryRecipeId = null; t.revision += 1; t.modifiedAt = nowIso();
                              s.recipes = s.recipes.filter((x) => x.id !== recipe.id);
                              s.project.recipeIds = s.project.recipeIds.filter((id) => id !== recipe.id);
                            }, 'Catch-up block removed (its checks remain listed below).')}>Remove block</button>
                          </>)}
                        </span>
                      )}
                      {!readOnly && !o.primaryRecipeId && (
                        <span>
                          <br /><AddBlock objective={o} excerpts={state.excerpts} teacherTexts={state.teacherTexts}
                            onCreate={(input) => {
                              try {
                                const check = input.checkInput ? makeCheck(p.id, o.id, input.checkInput) : undefined;
                                const recipe = makeRecipe(p.id, o.id, { title: input.title, readExcerptIds: input.excerptIds, readTeacherTextIds: input.teacherTextIds, practicePrompt: input.practicePrompt, ...(check ? { checkId: check.id } : {}), ...(input.readMinutes !== undefined ? { readMinutes: input.readMinutes } : {}), ...(input.practiceMinutes !== undefined ? { practiceMinutes: input.practiceMinutes } : {}), ...(input.checkMinutes !== undefined ? { checkMinutes: input.checkMinutes } : {}) });
                                void mutate((s) => {
                                  if (check) s.checks.push(approveCheck(check));
                                  const approved = approveRecipe(recipe);
                                  s.recipes.push(approved);
                                  s.project.recipeIds.push(approved.id);
                                  const t = s.objectives.find((x) => x.id === o.id)!;
                                  t.primaryRecipeId = approved.id; t.revision += 1; t.modifiedAt = nowIso();
                                }, 'Catch-up block created and approved. Approve the objective above before planning.');
                              } catch (e) { setError(e instanceof Error ? e.message : 'Could not create the block.'); }
                            }} />
                        </span>
                      )}
                      {objChecks.length > 0 && (
                        <span>
                          <br /><span className="hint">Checks: {objChecks.map((c) => `${c.prompt.slice(0, 40)} (${c.type}, ${c.approvedRevision === c.revision ? 'approved' : 'not approved'})`).join('; ')}</span>
                          {!readOnly && objChecks.filter((c) => c.approvedRevision !== c.revision).map((c) => (
                            <span key={c.id}>{' '}<button type="button" className="secondary" onClick={() => void mutate((s) => {
                              const t = s.checks.find((x) => x.id === c.id)!;
                              Object.assign(t, approveCheck(t));
                            })}>Approve check: {c.prompt.slice(0, 30)}</button></span>
                          ))}
                        </span>
                      )}
                    </li>);
                  })}
                </ul>
                {!readOnly && <AddObjective lesson={l} order={objs.length} onAdd={(input) => {
                  try {
                    const obj = makeObjective(p.id, l.id, input);
                    void mutate((s) => {
                      s.objectives.push(obj);
                      const les = s.lessons.find((x) => x.id === l.id)!;
                      les.objectiveIds.push(obj.id); les.revision += 1; les.modifiedAt = nowIso();
                      s.project.objectiveIds.push(obj.id);
                    }, 'Objective added (unapproved — approve it when ready).');
                  } catch (e) { setError(e instanceof Error ? e.message : 'Could not add objective.'); }
                }} />}
              </div>);
            })}
          </div>
          <div className="card">
            <h2>Prerequisites (mapped mode)</h2>
            {graph && !graph.ok && <div className="issue" role="alert">Graph problems: {graph.issues.map((i) => `${i.code}${i.witness ? ` (${i.witness.join(' → ')})` : ''}`).join('; ')}. Mapped plans are blocked until fixed; Direct mode still works.</div>}
            {graph?.ok && <p>Graph is valid: {state.edges.length} prerequisite edge(s).</p>}
            <div className="table-scroll"><table>
              <thead><tr><th>Earlier objective</th><th>Needed before</th><th>Reason</th><th>Approved</th><th /></tr></thead>
              <tbody>
                {state.edges.map((e) => (
                  <tr key={e.id}>
                    <td>{state.objectives.find((o) => o.id === e.fromObjectiveId)?.title ?? e.fromObjectiveId}</td>
                    <td>{state.objectives.find((o) => o.id === e.toObjectiveId)?.title ?? e.toObjectiveId}</td>
                    <td>{e.reason}</td>
                    <td>{e.approvedEdgeRevision === e.revision ? 'yes' : 'no'}</td>
                    <td>
                      {!readOnly && (<>
                        <button type="button" className="secondary" onClick={() => void mutate((s) => {
                          const t = s.edges.find((x) => x.id === e.id)!;
                          t.approvedFromRevision = state.objectives.find((o) => o.id === t.fromObjectiveId)?.revision ?? null;
                          t.approvedToRevision = state.objectives.find((o) => o.id === t.toObjectiveId)?.revision ?? null;
                          t.approvedEdgeRevision = t.revision; t.modifiedAt = nowIso();
                        }, 'Prerequisite re-approved against current objective revisions.')}>Re-approve</button>{' '}
                        <button type="button" className="danger" onClick={() => void mutate((s) => { s.edges = s.edges.filter((x) => x.id !== e.id); s.project.edgeIds = s.project.edgeIds.filter((id) => id !== e.id); }, 'Edge removed.')}>Remove</button>
                      </>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {!readOnly && <AddEdge objectives={state.objectives} onAdd={async (from, to, reason) => {
              const fromObj = state.objectives.find((o) => o.id === from);
              const toObj = state.objectives.find((o) => o.id === to);
              const e: Edge = {
                id: `${p.id}-e-${newId().slice(0, 8)}`, revision: 1, projectId: p.id,
                fromObjectiveId: from, toObjectiveId: to, kind: 'REQUIRED', reason,
                approvedFromRevision: fromObj?.revision ?? null, approvedToRevision: toObj?.revision ?? null, approvedEdgeRevision: 1, modifiedAt: nowIso(),
              };
              await mutate((s) => { s.edges.push(e); s.project.edgeIds.push(e.id); }, 'Prerequisite added and approved. If the graph is invalid, mapped planning stays blocked.');
            }} />}
          </div>
        </section>
      )}

      {tab === 'plan' && (
        <section aria-label="Plan and pack">
          <div className="card">
            <h2>Build a catch-up plan</h2>
            <label htmlFor="mode">Mode</label>
            <select id="mode" value={mode} onChange={(e) => { setMode(e.target.value as 'DIRECT' | 'MAPPED'); setDispositions([]); }}>
              <option value="DIRECT">Direct — essentials from lessons the pupil missed</option>
              <option value="MAPPED">Mapped — recorded prerequisites for the next lesson</option>
            </select>
            <fieldset>
              <legend>Lessons the pupil missed (taught only)</legend>
              {taughtLessons.map((l) => (
                <label key={l.id} style={{ fontWeight: 400 }}>
                  <input type="checkbox" checked={missed.includes(l.id)} onChange={(e) => setMissed((m) => e.target.checked ? [...m, l.id] : m.filter((x) => x !== l.id))} /> {l.title}
                </label>
              ))}
              {taughtLessons.length === 0 && <p className="hint">No taught lessons yet.</p>}
            </fieldset>
            {mode === 'MAPPED' && (
              <fieldset>
                <legend>Next-lesson targets</legend>
                {state.objectives.map((o) => (
                  <label key={o.id} style={{ fontWeight: 400 }}>
                    <input type="checkbox" checked={targets.includes(o.id)} onChange={(e) => setTargets((t) => e.target.checked ? [...t, o.id] : t.filter((x) => x !== o.id))} /> {o.title}
                  </label>
                ))}
              </fieldset>
            )}
            <label htmlFor="budget">Time budget (minutes, 5–90)</label>
            <input id="budget" type="number" min={5} max={90} value={budget} style={{ width: 120 }}
              onChange={(e) => setBudget(Number(e.target.value))} />
            <p style={{ display: 'flex', gap: 6 }}>{[10, 15, 20, 30].map((v) => <button key={v} type="button" className="secondary" onClick={() => setBudget(v)}>{v} min</button>)}</p>
            <label style={{ fontWeight: 400 }}>
              <input type="checkbox" checked={optionalPractice} onChange={(e) => setOptionalPractice(e.target.checked)} /> Include extra practice if time remains
            </label>
            <BatchCsv onRows={(rows) => {
              const lessonByTitle = new Map(state.lessons.map((l) => [l.title, l.id]));
              setMessage(`CSV accepted: ${rows.length} case(s). Aliases stay private — export only when you open a case. Lesson IDs matched: ${rows.flatMap((r) => r.missedLessonIds).filter((id) => lessonByTitle.has(id) || state.lessons.some((l) => l.id === id)).length}.`);
            }} />
            <p><button type="button" onClick={() => void runPlan()}>Compute plan</button></p>
          </div>

          {plan && (
            <div className="card" role="status" aria-label="Plan preview">
              <h2>Plan preview — {plan.outcome}</h2>
              <p>Scheduled {plan.scheduledMinutes} of {plan.budgetMinutes} minutes · {plan.stepCount} steps.</p>
              {plan.invalidReasons.length > 0 && <div className="danger-box">Invalid: {plan.invalidReasons.join(', ')}</div>}
              {plan.setupIssues.length > 0 && <div className="issue">Setup: {plan.setupIssues.join('; ')}</div>}
              <h3>Will be included</h3>
              {plan.scheduledRequired.length === 0 && <p className="hint">Nothing scheduled.</p>}
              <ul>
                {plan.scheduledRequired.map((b) => (
                  <li key={b.objectiveId}><strong>{state.objectives.find((o) => o.id === b.objectiveId)?.pupilLabel ?? b.objectiveId}</strong> — {b.minutes} min
                    <ul>{b.steps.map((s) => <li key={s.id}>{s.title} ({s.estimatedMinutes} min)</li>)}</ul>
                  </li>
                ))}
                {plan.scheduledOptional.map((o) => <li key={o.stepId}>Extra practice: {o.stepId} ({o.minutes} min)</li>)}
              </ul>
              <h3>Needs a decision or help</h3>
              <ul>
                {plan.rows.filter((r) => r.status !== 'SCHEDULED_REQUIRED' && r.status !== 'OPTIONAL_SCHEDULED' && r.status !== 'OPTIONAL_OMITTED').map((r) => (
                  <li key={r.objectiveId + r.status}>
                    {state.objectives.find((o) => o.id === r.objectiveId)?.pupilLabel ?? r.objectiveId}: <strong>{r.status}</strong>
                    {r.estimatedMinutes !== undefined && ` (${r.estimatedMinutes} min)`}
                    {r.blockedBy.length > 0 && ` — blocked by ${r.blockedBy.join(', ')}`}
                  </li>
                ))}
              </ul>
              {plan.trace.some((t) => t.state === 'CONFIRM_NEED' || t.state === 'DEFINITE_NEED') && (
                <div>
                  <h3>Teacher decisions</h3>
                  <p className="hint">Unknown items are never assumed known or needed. Decide each one; changes recompute the plan.</p>
                  {plan.trace.filter((t) => t.state === 'CONFIRM_NEED').map((t) => (
                    <p key={t.objectiveId}>
                      {state.objectives.find((o) => o.id === t.objectiveId)?.pupilLabel ?? t.objectiveId}:{' '}
                      {(['ACCEPTED_FOR_THIS_PLAN', 'NEED_CONFIRMED', 'DEFER_TO_HUMAN'] as const).map((s) => (
                        <button key={s} type="button" className="secondary" style={{ marginRight: 6 }}
                          onClick={() => {
                            const obj = state.objectives.find((o) => o.id === t.objectiveId);
                            const d: Disposition = {
                              objectiveId: t.objectiveId, objectiveRevision: obj?.revision ?? 1, status: s,
                              reason: 'Teacher decision in plan workspace', decisionAt: nowIso(), scopeTargetFingerprint: fingerprint,
                            };
                            setDispositions((prev) => [...prev.filter((x) => x.objectiveId !== t.objectiveId), d]);
                            setMessage(`Recorded “${s}” for ${t.objectiveId}. Recompute the plan.`);
                          }}>{s === 'ACCEPTED_FOR_THIS_PLAN' ? 'Known — accept' : s === 'NEED_CONFIRMED' ? 'Still needs it' : 'Handle in person'}</button>
                      ))}
                    </p>
                  ))}
                </div>
              )}
              <details>
                <summary>Private witness paths</summary>
                <ul>{plan.trace.map((t) => <li key={t.objectiveId}>{t.objectiveId}: {t.state} — {Object.values(t.witnessPaths).map((w) => w.join(' → ')).join(' | ') || 'direct'}</li>)}</ul>
              </details>
              <h3>Export</h3>
              <label style={{ fontWeight: 400 }}><input type="checkbox" checked={confirmPartial} onChange={(e) => setConfirmPartial(e.target.checked)} /> I understand this pack is partial and the pupil will be told to see me about the rest.</label>
              <label style={{ fontWeight: 400 }}><input type="checkbox" checked={confirmPublish} onChange={(e) => setConfirmPublish(e.target.checked)} /> I confirm I have permission to share the approved excerpts above with pupils, and they contain no pupil names or private notes.</label>
              <label style={{ fontWeight: 400 }}><input type="checkbox" checked={includeToken} onChange={(e) => setIncludeToken(e.target.checked)} /> Include a matching token in the pack and expected result file</label>
              <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" disabled={plan.outcome === 'INVALID'} onClick={() => void exportPack('PACK')}>Build pupil pack</button>
                <button type="button" className="secondary" disabled={plan.outcome === 'INVALID'} onClick={() => void exportPack('SUPPORT_NOTE')}>Build support note only</button>
              </p>
            </div>
          )}

          {packObj && packJson && (
            <div className="card">
              <h2>Pupil pack preview</h2>
              <p className="hint">{packObj.planStatus} · {packObj.activities.length} activities · ~{packObj.estimatedMinutes} min · pack {packObj.packId}</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="secondary" aria-pressed={!showTeacherGuide} onClick={() => setShowTeacherGuide(false)}>Pupil view</button>
                <button type="button" className="secondary" aria-pressed={showTeacherGuide} onClick={() => setShowTeacherGuide(true)}>Teacher guide (keys)</button>
              </div>
              {showTeacherGuide ? (
                <div role="region" aria-label="Teacher guide with practice keys">
                  <p className="issue">Teacher guide — contains practice keys. Keep separate from pupil copies; do not project this view.</p>
                  {packObj.activities.filter((a) => a.check).map((a) => (
                    <p key={a.id}><strong>{a.title}</strong> — key: {a.check!.type === 'SINGLE_CHOICE' ? a.check!.options?.find((o) => o.id === a.check!.correctOptionId)?.label : a.check!.type === 'EXACT_NUMERIC' ? (a.check!.expected?.d === '1' ? a.check!.expected?.n : `${a.check!.expected?.n}/${a.check!.expected?.d}`) : a.check!.type === 'ORDER_SEQUENCE' ? (a.check!.expectedOrder ?? []).join(' → ') : 'teacher discussion'}</p>
                  ))}
                </div>
              ) : (
                <StudentPlayer pack={packObj} />
              )}
              <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                <button type="button" onClick={() => downloadText(`rejoin-pack-${packObj.packId}.rejoin.json`, packJson)}>Download pack data (.rejoin.json)</button>
                <button type="button" className="secondary" onClick={() => downloadText(`rejoin-pack-${packObj.packId}.html`, standaloneHtml(packObj), 'text/html')}>Download standalone pupil page (.html)</button>
                <button type="button" className="secondary" onClick={() => window.print()}>Print</button>
              </p>
              <p className="hint">The standalone page works from <code>file://</code> with no network. Share pack files through your usual school channel; a pupil’s result file is an untrusted report until you review it.</p>
            </div>
          )}
        </section>
      )}

      {tab === 'evidence' && (
        <section aria-label="Evidence and review">
          <div className="card">
            <h2>Import a pupil result file</h2>
            <p className="hint">Build a pack in “Plan &amp; pack” first, then import the pupil’s result file here. Imports are observations only — Rejoin never grades or diagnoses mastery.</p>
            <input type="file" accept=".json,.txt" aria-label="Result file"
              onChange={(e) => { void importResultFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          </div>
          {imported.length === 0 && <p className="hint">No results imported yet.</p>}
          {imported.map((rec) => (
            <div className="card" key={rec.result.resultId}>
              <h3>Result {rec.result.resultId}</h3>
              <p className="hint">{rec.outcome}</p>
              <ul>
                {rec.result.progress.map((pr) => (
                  <li key={pr.activityId}>
                    {pr.activityId}: {pr.visited ? 'tried' : pr.skipped ? 'skipped' : 'not reached'}{pr.help ? ', asked for help' : ''}
                    {pr.check && ` · attempts ${pr.check.validAttempts} · first independent: ${pr.check.firstIndependent} · last: ${pr.check.lastOutcome}${pr.check.anyHint ? ' · hint used' : ''}${pr.check.anyReveal ? ' · answer shown' : ''}${pr.check.humanState !== 'not_checked' ? ` · human: ${pr.check.humanState}` : ''}`}
                  </li>
                ))}
              </ul>
              <ManualObservation resultId={rec.result.resultId} saved={reviews.filter((r) => String(r['resultId'] ?? '') === rec.result.resultId && r['kind'] === 'manual-observation')} onRecord={(text) => void persistReview('manual-observation', { resultId: rec.result.resultId, text })} />
            </div>
          ))}
          <div className="card">
            <h2>Storage, backup &amp; reset</h2>
            <p className="hint">Stored mode: {adapter?.mode ?? '…'} · Project revision {p.revision}</p>
            <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => void (async () => {
                const all = await adapter!.listProjects();
                const snaps: ProjectSnapshot[] = [];
                for (const pr of all) { const s = await adapter!.getProject(pr.id); if (s) snaps.push(s); }
                const text = await createBackup(snaps);
                downloadText(`rejoin-backup-${new Date().toISOString().slice(0, 10)}.rejoin-backup.json`, text);
              })()}>Download backup (unencrypted)</button>
              <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
                Restore backup
                <input type="file" accept=".json" aria-label="Backup file" onChange={(e) => void (async () => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const parsed = await parseBackup(await f.text());
                  if (!parsed.ok) { setError(`Backup rejected: ${parsed.issues.join('; ')}. Existing projects are untouched.`); return; }
                  for (const proj of parsed.envelope.projects) {
                    const id = (proj.project as Project).id;
                    const existing = await adapter!.getProject(id);
                    const expectRev = existing ? (existing.project as Project).revision : 0;
                    const r = await adapter!.putProject(proj, expectRev);
                    if (r === 'conflict') setError(`Restore conflict for ${id} — reload before retrying.`);
                  }
                  setMessage('Backup restored as new revisions. Nothing was auto-merged.');
                  window.location.reload();
                })()} />
              </label>
              <button type="button" className="danger" onClick={() => {
                if (window.confirm('Delete this project from this device? Exported pack files are not recalled. This cannot be undone without a backup.')) {
                  void adapter!.deleteProject(p.id).then(() => { window.location.hash = '#/projects'; });
                }
              }}>Delete project</button>
            </p>
            <p className="hint">Backups are unencrypted JSON — store them somewhere safe and treat them as sensitive.</p>
          </div>
        </section>
      )}
    </div>
  );
}

function UnitReview({ unit, readOnly, onApprove }: { unit: SourceUnit; readOnly?: boolean; onApprove: (start: number, end: number, label: string) => void }): React.JSX.Element {
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(Math.min(unit.text.length, 400));
  const [label, setLabel] = useState(unit.label);
  const preview = unit.text.slice(start, end);
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      <h4>{unit.label} {unit.selectable ? '' : '(not selectable — no readable text)'}</h4>
      {unit.warnings.length > 0 && <p className="issue">Warnings: {unit.warnings.join(', ')}</p>}
      <p className="serif" tabIndex={0} style={{ whiteSpace: 'pre-wrap', maxHeight: 180, overflow: 'auto' }}>{unit.text.slice(0, 2000)}{unit.text.length > 2000 ? '…' : ''}</p>
      {readOnly && <p className="hint">Read-only demo — create an editable copy to approve excerpts.</p>}
      {unit.selectable && !readOnly && (
        <>
          <label htmlFor={`s-${unit.id}`}>Start character</label>
          <input id={`s-${unit.id}`} type="number" min={0} max={unit.text.length} value={start} onChange={(e) => setStart(Number(e.target.value))} style={{ width: 140 }} />
          <label htmlFor={`e-${unit.id}`}>End character</label>
          <input id={`e-${unit.id}`} type="number" min={0} max={unit.text.length} value={end} onChange={(e) => setEnd(Number(e.target.value))} style={{ width: 140 }} />
          <p className="hint">Or select text directly in your browser and use these numbers to match. {unit.text.length} characters in this unit.</p>
          <p className="serif" style={{ whiteSpace: 'pre-wrap' }}><strong>Selected:</strong> {preview || '(empty)'}</p>
          <label htmlFor={`l-${unit.id}`}>Pupil-safe source label</label>
          <input id={`l-${unit.id}`} value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} style={{ width: '100%' }} />
          <p><button type="button" onClick={() => onApprove(start, end, label)}>Approve this excerpt</button></p>
        </>
      )}
    </div>
  );
}

function AddTeacherText({ onAdd, existing, onEdit, onToggleApprove, onRemove }: {
  onAdd: (t: string) => Promise<void>;
  existing: TeacherText[];
  onEdit: (id: string, text: string) => void;
  onToggleApprove: (id: string) => void;
  onRemove: (id: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  return (
    <div>
      <ul>
        {existing.map((t) => (
          <li key={t.id}>
            {editing === t.id ? (
              <span>
                <label htmlFor={`tt-edit-${t.id}`}>Edit explanation</label>
                <textarea id={`tt-edit-${t.id}`} value={editText} rows={3} onChange={(e) => setEditText(e.target.value)} style={{ width: '100%' }} />
                <button type="button" className="secondary" disabled={!editText.trim()} onClick={() => { onEdit(t.id, editText.trim()); setEditing(null); }}>Save (unapproves)</button>{' '}
                <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button>
              </span>
            ) : (
              <span>
                {t.text.slice(0, 160)}{t.text.length > 160 ? '…' : ''} <span className="badge">{t.approved ? 'approved' : 'not approved'}</span>{' '}
                <button type="button" className="secondary" onClick={() => { setEditing(t.id); setEditText(t.text); }}>Edit</button>{' '}
                <button type="button" className="secondary" onClick={() => onToggleApprove(t.id)}>{t.approved ? 'Unapprove' : 'Approve'}</button>{' '}
                <button type="button" className="danger" onClick={() => { if (window.confirm('Remove this teacher explanation? Recipes that use it will be unapproved.')) onRemove(t.id); }}>Remove</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <label htmlFor="tt-new">New teacher explanation</label>
      <textarea id="tt-new" value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%' }} placeholder="Write a short explanation in your own words…" />
      <p><button type="button" onClick={() => void onAdd(text).then(() => setText(''))}>Save explanation</button></p>
    </div>
  );
}

function AddEdge({ objectives, onAdd }: { objectives: Objective[]; onAdd: (from: string, to: string, reason: string) => Promise<void> }): React.JSX.Element {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  return (
    <div>
      <h3>Add prerequisite</h3>
      <label htmlFor="edge-from">Earlier objective</label>
      <select id="edge-from" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Choose…</option>{objectives.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</select>
      <label htmlFor="edge-to">Needed before</label>
      <select id="edge-to" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose…</option>{objectives.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</select>
      <label htmlFor="edge-reason">Reason (private)</label>
      <input id="edge-reason" value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: '100%' }} placeholder="Why is the earlier objective needed first?" />
      <p><button type="button" className="secondary" disabled={!from || !to || !reason.trim() || from === to} onClick={() => void onAdd(from, to, reason.trim())}>Add &amp; approve edge</button></p>
    </div>
  );
}

function BatchCsv({ onRows }: { onRows: (rows: Array<{ alias: string; missedLessonIds: string[] }>) => void }): React.JSX.Element {
  return (
    <div>
      <label htmlFor="batch-csv">Batch cases (optional CSV: alias, missed lesson IDs)</label>
      <input id="batch-csv" type="file" accept=".csv" aria-label="Batch CSV"
        onChange={(e) => void (async () => {
          const f = e.target.files?.[0];
          if (!f) return;
          const parsed = parseAliasCsv(await f.text());
          if (!parsed.ok) { window.alert(`CSV rejected: ${parsed.issues.join('; ')}`); return; }
          onRows(parsed.rows);
        })()} />
      <p className="hint">Up to 100 rows. Aliases are private labels only and never appear in pupil packs.</p>
    </div>
  );
}

function ManualObservation({ resultId, saved, onRecord }: {
  resultId: string;
  saved: Array<Record<string, unknown>>;
  onRecord: (text: string) => void;
}): React.JSX.Element {
  const [note, setNote] = useState('');
  const [confirmScope, setConfirmScope] = useState(false);
  return (
    <div>
      <h4>Manual observation for {resultId}</h4>
      <label htmlFor={`mo-${resultId}`}>What you observed on paper / in class</label>
      <input id={`mo-${resultId}`} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: '100%' }} placeholder="e.g. Completed paper version; still unsure about brackets." />
      <label style={{ fontWeight: 400 }}>
        <input type="checkbox" checked={confirmScope} onChange={(e) => setConfirmScope(e.target.checked)} />
        I confirm this observation is ready to be saved for this pupil’s review record. (Saved observations do not change plans until you explicitly accept them again.)
      </label>
      <p><button type="button" className="secondary" disabled={!note.trim() || !confirmScope} onClick={() => { onRecord(note.trim()); setNote(''); setConfirmScope(false); }}>Record observation</button></p>
      {saved.map((r, i) => <p key={String(r['id'] ?? i)} className="hint">Recorded {String(r['at'] ?? '')}: {String(r['text'] ?? '')}</p>)}
    </div>
  );
}

function ProjectMetaEditor({ title, description, archived, onRename, onArchive }: {
  title: string; description: string; archived: boolean;
  onRename: (t: string, d: string) => void; onArchive: (a: boolean) => void;
}): React.JSX.Element {
  const [t, setT] = useState(title);
  const [d, setD] = useState(description);
  useEffect(() => { setT(title); setD(description); }, [title, description]);
  return (
    <div>
      <label htmlFor="proj-title">Project title</label>
      <input id="proj-title" value={t} maxLength={120} onChange={(e) => setT(e.target.value)} style={{ width: '100%' }} />
      <label htmlFor="proj-desc">Description (private)</label>
      <textarea id="proj-desc" value={d} maxLength={1000} rows={2} onChange={(e) => setD(e.target.value)} style={{ width: '100%' }} />
      <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="secondary" disabled={!t.trim() || (t === title && d === description)} onClick={() => onRename(t.trim(), d)}>Save title &amp; description</button>
        <button type="button" className="secondary" onClick={() => onArchive(!archived)}>{archived ? 'Unarchive project' : 'Archive project'}</button>
      </p>
    </div>
  );
}

function RenameInline({ id, label, value, onSave }: { id: string; label: string; value: string; onSave: (v: string) => void }): React.JSX.Element {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  return (
    <span>
      <label htmlFor={id} className="hint" style={{ display: 'inline' }}>{label}: </label>
      <input id={id} value={v} maxLength={500} onChange={(e) => setV(e.target.value)} style={{ width: 180 }} />{' '}
      <button type="button" className="secondary" disabled={!v.trim() || v === value} onClick={() => onSave(v.trim())}>Save</button>
    </span>
  );
}

function AddLesson({ existingCount, onAdd }: { existingCount: number; onAdd: (title: string, st: Lesson['instructionState']) => void }): React.JSX.Element {
  const [title, setTitle] = useState('');
  const [st, setSt] = useState<Lesson['instructionState']>('DRAFT');
  return (
    <div style={{ border: '1px dashed var(--border)', borderRadius: 10, padding: 12, marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>Add lesson</h3>
      <label htmlFor="new-lesson-title">Lesson title</label>
      <input id="new-lesson-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fractions, week 3" style={{ width: '100%' }} />
      <label htmlFor="new-lesson-state">Status</label>
      <select id="new-lesson-state" value={st} onChange={(e) => setSt(e.target.value as Lesson['instructionState'])}>
        <option value="DRAFT">Draft</option><option value="TAUGHT">Taught</option><option value="PLANNED">Planned (next)</option>
      </select>
      <p><button type="button" disabled={!title.trim()} onClick={() => { onAdd(title, st); setTitle(''); }}>Add lesson {existingCount + 1}</button></p>
    </div>
  );
}

function AddObjective({ lesson, order, onAdd }: { lesson: Lesson; order: number; onAdd: (i: { title: string; pupilLabel: string; importance: Objective['importance']; order: number }) => void }): React.JSX.Element {
  const [title, setTitle] = useState('');
  const [pupil, setPupil] = useState('');
  const [imp, setImp] = useState<Objective['importance']>('ESSENTIAL');
  return (
    <div style={{ marginTop: 8 }}>
      <h4 style={{ marginBottom: 4 }}>Add objective to “{lesson.title}”</h4>
      <label htmlFor={`no-t-${lesson.id}`}>Objective title (staff)</label>
      <input id={`no-t-${lesson.id}`} value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} style={{ width: '100%' }} placeholder="e.g. Solve multi-step equations" />
      <label htmlFor={`no-p-${lesson.id}`}>Pupil label (short, pupil-safe)</label>
      <input id={`no-p-${lesson.id}`} value={pupil} maxLength={120} onChange={(e) => setPupil(e.target.value)} style={{ width: '100%' }} placeholder="e.g. Solving equations with brackets" />
      <label htmlFor={`no-i-${lesson.id}`}>Importance</label>
      <select id={`no-i-${lesson.id}`} value={imp} onChange={(e) => setImp(e.target.value as Objective['importance'])}>
        <option value="ESSENTIAL">Essential</option><option value="OPTIONAL">Optional</option>
      </select>
      <p><button type="button" className="secondary" disabled={!title.trim() || !pupil.trim()} onClick={() => { onAdd({ title, pupilLabel: pupil, importance: imp, order }); setTitle(''); setPupil(''); }}>Add objective</button></p>
    </div>
  );
}

interface BlockInput {
  title: string; excerptIds: string[]; teacherTextIds: string[]; practicePrompt: string;
  checkInput?: NewCheckInput | undefined;
  readMinutes?: number; practiceMinutes?: number; checkMinutes?: number;
}

function AddBlock({ objective, excerpts, teacherTexts, onCreate }: {
  objective: Objective; excerpts: ApprovedExcerpt[]; teacherTexts: TeacherText[];
  onCreate: (i: BlockInput) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(`Catch-up: ${objective.pupilLabel}`);
  const [excerptSel, setExcerptSel] = useState<string[]>([]);
  const [ttSel, setTtSel] = useState<string[]>([]);
  const [practice, setPractice] = useState('');
  const [readMin, setReadMin] = useState(3);
  const [practiceMin, setPracticeMin] = useState(3);
  const [checkMin, setCheckMin] = useState(2);
  const approvedExcerpts = excerpts.filter((e) => e.approved);
  const approvedTT = teacherTexts.filter((t) => t.approved);
  const hasExplanation = excerptSel.length > 0 || ttSel.length > 0;
  if (!open) return <button type="button" className="secondary" onClick={() => setOpen(true)}>Build catch-up block</button>;
  return (
    <span style={{ display: 'block', border: '1px dashed var(--border)', borderRadius: 10, padding: 12, marginTop: 6 }}>
      <strong>Build catch-up block for “{objective.pupilLabel}”</strong>
      <label htmlFor={`bb-t-${objective.id}`}>Block title</label>
      <input id={`bb-t-${objective.id}`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} style={{ width: '100%' }} />
      <fieldset>
        <legend>Explanation reading (pick at least one approved item)</legend>
        {approvedExcerpts.length === 0 && approvedTT.length === 0 && <p className="hint">No approved excerpts or teacher explanations yet — import material and approve an excerpt in the Materials tab first.</p>}
        {approvedExcerpts.map((e) => (
          <label key={e.id} style={{ fontWeight: 400 }}>
            <input type="checkbox" checked={excerptSel.includes(e.id)} onChange={(ev) => setExcerptSel((v) => ev.target.checked ? [...v, e.id] : v.filter((x) => x !== e.id))} />
            Excerpt: {e.publicSourceLabel} — “{e.excerptText.slice(0, 60)}…”
          </label>
        ))}
        {approvedTT.map((t) => (
          <label key={t.id} style={{ fontWeight: 400 }}>
            <input type="checkbox" checked={ttSel.includes(t.id)} onChange={(ev) => setTtSel((v) => ev.target.checked ? [...v, t.id] : v.filter((x) => x !== t.id))} />
            Teacher explanation: {t.text.slice(0, 60)}…
          </label>
        ))}
      </fieldset>
      <label htmlFor={`bb-pr-${objective.id}`}>Practice prompt (optional)</label>
      <textarea id={`bb-pr-${objective.id}`} value={practice} rows={2} onChange={(e) => setPractice(e.target.value)} style={{ width: '100%' }} placeholder="Try …" />
      <label htmlFor={`bb-rm-${objective.id}`}>Reading minutes</label>
      <input id={`bb-rm-${objective.id}`} type="number" min={1} max={30} value={readMin} style={{ width: 90 }} onChange={(e) => setReadMin(Number(e.target.value))} />
      <label htmlFor={`bb-pm-${objective.id}`}>Practice minutes</label>
      <input id={`bb-pm-${objective.id}`} type="number" min={1} max={30} value={practiceMin} style={{ width: 90 }} onChange={(e) => setPracticeMin(Number(e.target.value))} />
      <CheckBuilder objectiveId={objective.id} onInput={() => undefined} render={(builderApi) => (
        <span>
          <label htmlFor={`bb-cm-${objective.id}`}>Check minutes</label>
          <input id={`bb-cm-${objective.id}`} type="number" min={1} max={30} value={checkMin} style={{ width: 90 }} onChange={(e) => setCheckMin(Number(e.target.value))} />
          <p><button type="button" disabled={!title.trim() || !hasExplanation || !builderApi.valid} onClick={() => { onCreate({ title, excerptIds: excerptSel, teacherTextIds: ttSel, practicePrompt: practice, checkInput: builderApi.input, readMinutes: readMin, practiceMinutes: practiceMin, checkMinutes: checkMin }); setOpen(false); }}>Create approved block</button>
          {' '}<button type="button" className="secondary" onClick={() => setOpen(false)}>Cancel</button></p>
          {!hasExplanation && <p className="hint">Pick an approved excerpt or teacher explanation so the planner can schedule this block.</p>}
        </span>
      )} />
    </span>
  );
}

function CheckBuilder({ objectiveId, onInput, render }: {
  objectiveId: string; onInput: (i: NewCheckInput | undefined) => void;
  render: (api: { valid: boolean; input: NewCheckInput | undefined }) => React.ReactNode;
}): React.JSX.Element {
  const [kind, setKind] = useState<'NONE' | 'SINGLE_CHOICE' | 'ORDER_SEQUENCE' | 'EXACT_NUMERIC' | 'HUMAN_CHECK'>('NONE');
  const [prompt, setPrompt] = useState('');
  const [hint, setHint] = useState('');
  const [feedback, setFeedback] = useState('');
  const [allowReveal, setAllowReveal] = useState(true);
  const [opts, setOpts] = useState<string[]>(['', '']);
  const [correctIdx, setCorrectIdx] = useState(0);
  const [items, setItems] = useState<string[]>(['', '']);
  const [orderText, setOrderText] = useState('');
  const [expected, setExpected] = useState('');
  const base = `cb-${objectiveId}`;
  let input: NewCheckInput | undefined;
  let valid = true;
  if (kind === 'NONE') { valid = true; }
  else if (kind === 'SINGLE_CHOICE') {
    const clean = opts.map((o) => o.trim());
    valid = !!prompt.trim() && clean.length >= 2 && clean.every((o) => o.length > 0) && new Set(clean).size === clean.length && correctIdx >= 0 && correctIdx < clean.length;
    if (valid) input = { type: 'SINGLE_CHOICE', prompt, options: clean.map((label) => ({ label })), correctIndex: correctIdx, hint: hint || undefined, feedback: feedback || undefined, allowReveal };
  } else if (kind === 'ORDER_SEQUENCE') {
    const clean = items.map((o) => o.trim());
    const orderLabels = orderText.split(',').map((o) => o.trim()).filter(Boolean);
    valid = !!prompt.trim() && clean.length >= 2 && clean.every((o) => o.length > 0) && new Set(clean).size === clean.length
      && orderLabels.length === clean.length && orderLabels.every((l) => clean.includes(l)) && new Set(orderLabels).size === orderLabels.length;
    if (valid) input = { type: 'ORDER_SEQUENCE', prompt, items: clean, expectedOrderLabels: orderLabels, hint: hint || undefined, feedback: feedback || undefined, allowReveal };
  } else if (kind === 'EXACT_NUMERIC') {
    valid = !!prompt.trim() && !!expected.trim();
    if (valid) input = { type: 'EXACT_NUMERIC', prompt, expectedText: expected, hint: hint || undefined, feedback: feedback || undefined, allowReveal };
  } else {
    valid = !!prompt.trim();
    if (valid) input = { type: 'HUMAN_CHECK', prompt };
  }
  void onInput;
  return (
    <span>
      <label htmlFor={`${base}-kind`}>Ending check (optional)</label>
      <select id={`${base}-kind`} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
        <option value="NONE">No check</option>
        <option value="SINGLE_CHOICE">Single choice</option>
        <option value="ORDER_SEQUENCE">Put in order</option>
        <option value="EXACT_NUMERIC">Exact number</option>
        <option value="HUMAN_CHECK">Discuss with teacher</option>
      </select>
      {kind !== 'NONE' && (<>
        <label htmlFor={`${base}-prompt`}>Check question (pupil-safe)</label>
        <input id={`${base}-prompt`} value={prompt} maxLength={2000} onChange={(e) => setPrompt(e.target.value)} style={{ width: '100%' }} />
        {kind === 'SINGLE_CHOICE' && (<>
          {opts.map((o, i) => (
            <span key={i}>
              <label htmlFor={`${base}-opt${i}`}>Option {i + 1}</label>
              <input id={`${base}-opt${i}`} value={o} maxLength={500} onChange={(e) => setOpts(opts.map((x, j) => j === i ? e.target.value : x))} style={{ width: '100%' }} />
              <label style={{ fontWeight: 400 }}><input type="radio" name={`${base}-correct`} checked={correctIdx === i} onChange={() => setCorrectIdx(i)} /> Correct answer</label>
            </span>
          ))}
          <p><button type="button" className="secondary" disabled={opts.length >= 6} onClick={() => setOpts([...opts, ''])}>Add option</button></p>
        </>)}
        {kind === 'ORDER_SEQUENCE' && (<>
          {items.map((o, i) => (
            <span key={i}>
              <label htmlFor={`${base}-item${i}`}>Item {i + 1}</label>
              <input id={`${base}-item${i}`} value={o} maxLength={500} onChange={(e) => setItems(items.map((x, j) => j === i ? e.target.value : x))} style={{ width: '100%' }} />
            </span>
          ))}
          <p><button type="button" className="secondary" disabled={items.length >= 8} onClick={() => setItems([...items, ''])}>Add item</button></p>
          <label htmlFor={`${base}-order`}>Correct order — type the item texts separated by commas, in order</label>
          <input id={`${base}-order`} value={orderText} onChange={(e) => setOrderText(e.target.value)} style={{ width: '100%' }} placeholder="First item, Second item, Third item" />
        </>)}
        {kind === 'EXACT_NUMERIC' && (<>
          <label htmlFor={`${base}-expected`}>Correct answer (integer, decimal with a dot, or fraction like 3/4)</label>
          <input id={`${base}-expected`} value={expected} onChange={(e) => setExpected(e.target.value)} style={{ width: '100%' }} />
        </>)}
        {kind !== 'HUMAN_CHECK' && (<>
          <label htmlFor={`${base}-hint`}>Hint shown on request (optional)</label>
          <input id={`${base}-hint`} value={hint} maxLength={1000} onChange={(e) => setHint(e.target.value)} style={{ width: '100%' }} />
          <label htmlFor={`${base}-fb`}>Feedback if not matched (optional)</label>
          <input id={`${base}-fb`} value={feedback} maxLength={2000} onChange={(e) => setFeedback(e.target.value)} style={{ width: '100%' }} />
          <label style={{ fontWeight: 400 }}><input type="checkbox" checked={allowReveal} onChange={(e) => setAllowReveal(e.target.checked)} /> Allow pupil to reveal the practice answer</label>
        </>)}
        {!valid && <p className="hint" role="status">Complete the check fields (unique options/items; correct answer chosen) to enable creating the block.</p>}
      </>)}
      {render({ valid, input })}
    </span>
  );
}

export function standaloneHtml(pack: StudentPack): string {
  const json = JSON.stringify(pack).replace(/</g, '\\u003c');
  const title = pack.title.replace(/[<>&"]/g, '');
  const locale = /^[a-z]{2}(-[A-Z]{2})?$/.test(pack.locale) ? pack.locale : 'en-GB';
  return `<!doctype html>
<html lang="${locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none'">
<title>${title} — Rejoin practice</title>
<style>body{font-family:'Avenir Next',Avenir,'Segoe UI',system-ui,sans-serif;background:#F4F6F1;color:#17332C;line-height:1.6;margin:0}main{max-width:780px;margin:0 auto;padding:28px 20px 64px}h1{font-size:2rem;letter-spacing:-.02em;line-height:1.15}.hint{color:#54695F;font-size:14px}.card{background:#fff;border:1px solid #D8DFD2;border-radius:18px;padding:24px 26px;margin:18px 0;box-shadow:0 1px 2px rgba(23,51,44,.05),0 8px 24px -12px rgba(23,51,44,.14)}button{min-height:44px;padding:9px 18px;border-radius:10px;border:1px solid #14604A;background:linear-gradient(180deg,#186B52,#14604A);color:#fff;font-size:15.5px;font-weight:600;cursor:pointer}button.secondary{background:#fff;color:#14604A;border-color:#B9C6B4}button:disabled{opacity:.5;cursor:not-allowed}input{min-height:44px;padding:9px 12px;border:1px solid #B9C6B4;border-radius:10px;font-size:16px;width:100%;box-sizing:border-box}label{display:block;margin:12px 0 4px;font-weight:600}.issue{background:#FFF3D9;color:#75500F;border:1px solid #EAD9A8;border-left:4px solid #C07F2E;border-radius:12px;padding:12px 16px}.success-box{background:#EAF4EC;color:#1C4D33;border:1px solid #B9D6BE;border-left:4px solid #2E7D4F;border-radius:12px;padding:12px 16px}pre{white-space:pre-wrap}:focus-visible{outline:3px solid #1D5FA8;outline-offset:2px}</style>
</head><body><main id="app" aria-live="polite"><p>Loading practice…</p></main>
<script id="pack" type="application/json">${json}<\/script>
<script>
${STANDALONE_BUNDLE}
<\/script>
</body></html>`;
}

