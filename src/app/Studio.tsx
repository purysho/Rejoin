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
    const next = clone(state);
    fn(next);
    if (await save(next) && msg) setMessage(msg);
  }, [state, save]);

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
      <p className="hint">Revision {p.revision} · {state.sources.length} source(s) · {state.lessons.length} lesson(s) · {state.objectives.length} objective(s)</p>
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
          <div className="card">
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
          </div>
          {state.sources.map((src) => (
            <div className="card" key={src.id}>
              <h3>{src.displayName} <span className="badge">{src.kind}</span> <span className="badge">{src.parseStatus}</span></h3>
              <p className="hint">Parser {src.parserId} {src.parserVersion} · SHA-256 {src.rawSha256.slice(0, 12)}…</p>
              {src.warningCodes.length > 0 && <p className="issue">Warnings: {src.warningCodes.join(', ')}</p>}
              {state.sourceUnits.filter((u) => u.sourceId === src.id).map((u) => (
                <UnitReview key={u.id} unit={u} onApprove={(a, b, label) => void approveExcerpt(u, a, b, label)} />
              ))}
            </div>
          ))}
          <div className="card">
            <h2>Approved excerpts</h2>
            {state.excerpts.length === 0 && <p className="hint">None yet. Approve excerpts above; only approved text can appear in pupil packs.</p>}
            <ul>
              {state.excerpts.map((e) => <li key={e.id}><strong>{e.publicSourceLabel}</strong> — “{e.excerptText.slice(0, 90)}{e.excerptText.length > 90 ? '…' : ''}”</li>)}
            </ul>
          </div>
          <div className="card">
            <h2>Teacher explanations</h2>
            <p className="hint">Add your own explanation text. It is labelled “Teacher explanation” in pupil packs.</p>
            <AddTeacherText onAdd={async (text) => {
              if (!text.trim()) return;
              const tt: TeacherText = {
                id: `${p.id}-tt-${newId().slice(0, 8)}`, revision: 1, projectId: p.id, text: text.trim(),
                purpose: 'EXPLANATION', relatedExcerptIds: [], attribution: 'Teacher explanation', approvalLabel: 'Teacher explanation',
                approved: true, approvedAt: nowIso(), modifiedAt: nowIso(),
              };
              await mutate((s) => { s.teacherTexts.push(tt); }, 'Teacher explanation saved.');
            }} existing={state.teacherTexts} />
          </div>
        </section>
      )}

      {tab === 'lessons' && (
        <section aria-label="Lessons and objectives">
          <div className="card">
            <h2>Lessons &amp; objectives</h2>
            <p className="hint">Mark lessons taught/planned, essential or optional, and add prerequisites. Edits save immediately (revision {p.revision}). This demo project is fully approved; new objectives start unapproved, which blocks mapped plans until approved — flip “Approved” when ready.</p>
            {state.lessons.slice().sort((a, b) => a.ordinal - b.ordinal).map((l) => (
              <div key={l.id} style={{ borderTop: '1px solid var(--border)', padding: '10px 0' }}>
                <strong>Lesson {l.ordinal + 1}: {l.title}</strong>{' '}
                <select aria-label={`Instruction state for ${l.title}`} value={l.instructionState}
                  onChange={(e) => void mutate((s) => {
                    const t = s.lessons.find((x) => x.id === l.id)!;
                    t.instructionState = e.target.value as Lesson['instructionState'];
                    t.revision += 1; t.modifiedAt = nowIso();
                  })}>
                  <option value="TAUGHT">Taught</option><option value="PLANNED">Planned (next)</option><option value="DRAFT">Draft</option>
                </select>
                <ul style={{ marginTop: 6 }}>
                  {state.objectives.filter((o) => o.lessonId === l.id).map((o) => (
                    <li key={o.id}>
                      <label style={{ display: 'inline' }}>
                        <input type="checkbox" checked={o.importance === 'ESSENTIAL'} aria-label={`Essential: ${o.title}`}
                          onChange={(e) => void mutate((s) => {
                            const t = s.objectives.find((x) => x.id === o.id)!;
                            t.importance = e.target.checked ? 'ESSENTIAL' : 'OPTIONAL';
                            t.revision += 1; t.modifiedAt = nowIso();
                          })} />{' '}
                        {o.title} <span className="hint">({o.pupilLabel})</span>
                      </label>{' '}
                      <span className="badge">{o.importance}</span>
                      <span className="badge">{o.approvedRevision === o.revision ? 'approved' : 'not approved'}</span>
                      {o.approvedRevision !== o.revision && (
                        <button type="button" className="secondary" onClick={() => void mutate((s) => {
                          const t = s.objectives.find((x) => x.id === o.id)!;
                          t.approvedRevision = t.revision; t.approvedAt = nowIso(); t.modifiedAt = nowIso();
                        })}>Approve objective</button>
                      )}{' '}
                      {o.primaryRecipeId && (
                        <button type="button" className="secondary" onClick={() => void mutate((s) => {
                          const t = s.objectives.find((x) => x.id === o.id)!;
                          t.primaryRecipeId = null; t.revision += 1; t.modifiedAt = nowIso();
                        })}>Remove catch-up block</button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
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
                    <td><button type="button" className="danger" onClick={() => void mutate((s) => { s.edges = s.edges.filter((x) => x.id !== e.id); s.project.edgeIds = s.project.edgeIds.filter((id) => id !== e.id); }, 'Edge removed.')}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <AddEdge objectives={state.objectives} onAdd={async (from, to, reason) => {
              const e: Edge = {
                id: `${p.id}-e-${newId().slice(0, 8)}`, revision: 1, projectId: p.id,
                fromObjectiveId: from, toObjectiveId: to, kind: 'REQUIRED', reason,
                approvedFromRevision: 1, approvedToRevision: 1, approvedEdgeRevision: 1, modifiedAt: nowIso(),
              };
              await mutate((s) => { s.edges.push(e); s.project.edgeIds.push(e.id); }, 'Prerequisite added and approved. If the graph is invalid, mapped planning stays blocked.');
            }} />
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
              <ManualObservation resultId={rec.result.resultId} />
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

function UnitReview({ unit, onApprove }: { unit: SourceUnit; onApprove: (start: number, end: number, label: string) => void }): React.JSX.Element {
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(Math.min(unit.text.length, 400));
  const [label, setLabel] = useState(unit.label);
  const preview = unit.text.slice(start, end);
  return (
    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      <h4>{unit.label} {unit.selectable ? '' : '(not selectable — no readable text)'}</h4>
      {unit.warnings.length > 0 && <p className="issue">Warnings: {unit.warnings.join(', ')}</p>}
      <p className="serif" style={{ whiteSpace: 'pre-wrap', maxHeight: 180, overflow: 'auto' }}>{unit.text.slice(0, 2000)}{unit.text.length > 2000 ? '…' : ''}</p>
      {unit.selectable && (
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

function AddTeacherText({ onAdd, existing }: { onAdd: (t: string) => Promise<void>; existing: TeacherText[] }): React.JSX.Element {
  const [text, setText] = useState('');
  return (
    <div>
      <ul>{existing.map((t) => <li key={t.id}>{t.text.slice(0, 120)}{t.text.length > 120 ? '…' : ''}</li>)}</ul>
      <label htmlFor="tt-new">New teacher explanation</label>
      <textarea id="tt-new" value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%' }} placeholder="Write a short explanation in your own words…" />
      <p><button type="button" className="secondary" onClick={() => void onAdd(text).then(() => setText(''))}>Save explanation</button></p>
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

function ManualObservation({ resultId }: { resultId: string }): React.JSX.Element {
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  return (
    <div>
      <h4>Manual observation for {resultId}</h4>
      <label htmlFor={`mo-${resultId}`}>What you observed on paper / in class</label>
      <input id={`mo-${resultId}`} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: '100%' }} placeholder="e.g. Completed paper version; still unsure about brackets." />
      <p><button type="button" className="secondary" onClick={() => {
        if (!note.trim()) return;
        setSaved((s) => [...s, note.trim()]);
        setNote('');
      }}>Record observation (needs your explicit confirmation before any future plan uses it)</button></p>
      {saved.map((s, i) => <p key={i} className="hint">Recorded: {s}</p>)}
    </div>
  );
}

export function standaloneHtml(pack: StudentPack): string {
  const json = JSON.stringify(pack).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="${pack.locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>${pack.title.replace(/</g, '')} — Rejoin practice</title>
<style>body{font-family:'Avenir Next',Avenir,'Segoe UI',system-ui,sans-serif;background:#F4F6F1;color:#17332C;line-height:1.6;margin:0}main{max-width:780px;margin:0 auto;padding:28px 20px 64px}h1{font-size:2rem;letter-spacing:-.02em;line-height:1.15}.hint{color:#54695F;font-size:14px}.card{background:#fff;border:1px solid #D8DFD2;border-radius:18px;padding:24px 26px;margin:18px 0;box-shadow:0 1px 2px rgba(23,51,44,.05),0 8px 24px -12px rgba(23,51,44,.14)}button{min-height:44px;padding:9px 18px;border-radius:10px;border:1px solid #14604A;background:linear-gradient(180deg,#186B52,#14604A);color:#fff;font-size:15.5px;font-weight:600;cursor:pointer}button.secondary{background:#fff;color:#14604A;border-color:#B9C6B4}button:disabled{opacity:.5;cursor:not-allowed}input{min-height:44px;padding:9px 12px;border:1px solid #B9C6B4;border-radius:10px;font-size:16px}label{display:block;margin:12px 0 4px;font-weight:600}.issue{background:#FFF3D9;color:#75500F;border:1px solid #EAD9A8;border-left:4px solid #C07F2E;border-radius:12px;padding:12px 16px}pre{white-space:pre-wrap}:focus-visible{outline:3px solid #1D5FA8;outline-offset:2px}</style>
</head><body><main id="app" aria-live="polite"><p>Loading practice…</p></main>
<script id="pack" type="application/json">${json}<\/script>
<script>
(function(){
  var pack = JSON.parse(document.getElementById('pack').textContent);
  var app = document.getElementById('app');
  function el(tag, cls, text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!==undefined) e.textContent=text; return e; }
  function gcd(a,b){ a=a<0n?-a:a; b=b<0n?-b:b; while(b!==0n){ var t=a%b; a=b; b=t; } return a===0n?1n:a; }
  function norm(n,d){ if(d<0n){n=-n;d=-d;} if(n===0n) return [0n,1n]; var g=gcd(n,d); return [n/g,d/g]; }
  function parseNum(s){ s=String(s).trim(); if(!s||s.length>32) return null;
    if(s.indexOf('/')>=0){ var p=s.split('/'); if(p.length!==2) return null; if(!/^[+-]?[0-9]+$/.test(p[0])||!/^[0-9]+$/.test(p[1])) return null; var dn=BigInt(p[1]); if(dn===0n) return null; return norm(BigInt(p[0]),dn); }
    if(!/^[+-]?(\\d+|\\d*\\.\\d+|\\d+\\.\\d*)$/.test(s)) return null; var neg=false; var t2=s; if(t2[0]==='-'){neg=true;t2=t2.slice(1);} else if(t2[0]==='+'){t2=t2.slice(1);}
    var dot=t2.indexOf('.'); if(dot<0) return norm(BigInt(t2)*(neg?-1n:1n),1n); var ip=t2.slice(0,dot)||'0'; var fp=t2.slice(dot+1); if(fp.length>6) return null;
    return norm(BigInt((ip+fp)||'0')*(neg?-1n:1n), 10n**BigInt(fp.length)); }
  function canon(v){ if(v===null||typeof v!=='object') return JSON.stringify(v); if(Array.isArray(v)) return '['+v.map(canon).join(',')+']'; var ks=Object.keys(v).sort(); return '{'+ks.map(function(k){return JSON.stringify(k)+':'+canon(v[k]);}).join(',')+'}'; }
  var state={idx:0, prog:{}, ans:{}, ord:{}, fb:{}};
  pack.activities.forEach(function(a){ state.prog[a.id]={activityId:a.id,visited:false,skipped:false,help:false}; if(a.check) state.prog[a.id].check={checkId:a.check.id,validAttempts:0,firstIndependent:'none',firstOutcome:'none',hintBeforeFirst:false,revealBeforeFirst:false,anyHint:false,anyReveal:false,lastOutcome:'none',laterMatched:false,humanState:'not_checked'}; });
  function submit(a){
    var c=a.check; var cp=state.prog[a.id].check; if(cp.validAttempts>=20){ state.fb[a.id]='You have tried this many times. Review the material or ask your teacher for help.'; render(); return; }
    var matched=null;
    if(c.type==='SINGLE_CHOICE'){ var sel=state.ans[a.id]; if(!sel){ state.fb[a.id]='Choose one answer first.'; render(); return; } matched=(sel===c.correctOptionId); }
    else if(c.type==='ORDER_SEQUENCE'){ var ids=state.ord[a.id]||c.items.map(function(i){return i.id;}); matched=ids.length===c.expectedOrder.length && ids.every(function(v,i){return v===c.expectedOrder[i];}); }
    else if(c.type==='EXACT_NUMERIC'){ var pv=parseNum(state.ans[a.id]||''); if(!pv){ state.fb[a.id]='Enter an integer, decimal with a dot, or fraction with a positive denominator.'; render(); return; } var ev=norm(BigInt(c.expected.n),BigInt(c.expected.d)); matched=(pv[0]===ev[0]&&pv[1]===ev[1]); }
    else { return; }
    if(cp.validAttempts===0){ cp.firstOutcome=matched?'matched':'not_matched'; cp.firstIndependent=cp.hintBeforeFirst||cp.revealBeforeFirst?'none':cp.firstOutcome; }
    else if(matched) cp.laterMatched=true;
    cp.validAttempts+=1; cp.lastOutcome=matched?'matched':'not_matched'; if(cp.validAttempts===1) cp.lastOutcome=cp.firstOutcome;
    state.prog[a.id].visited=true;
    state.fb[a.id]=matched?'Matched the practice key. This is practice, not a grade.':(c.feedback||'Not yet. Review the material or ask for help.');
    render();
  }
  function render(){
    app.textContent='';
    var h1=el('h1',null,pack.title); app.appendChild(h1);
    app.appendChild(el('p','hint','Practice pack · about '+pack.estimatedMinutes+' minutes · '+pack.planStatus));
    if(pack.humanActions && pack.humanActions.length){ var hc=el('div','card'); hc.appendChild(el('h2',null,'Please talk to your teacher')); var ul=el('ul'); pack.humanActions.forEach(function(t){ ul.appendChild(el('li',null,t)); }); hc.appendChild(ul); app.appendChild(hc); }
    var a=pack.activities[state.idx];
    if(!a){ var done=el('div','card'); done.appendChild(el('p',null,'No activities to practise right now. Your teacher will help you in person.')); app.appendChild(done); }
    else {
      var card=el('article','card');
      card.appendChild(el('p','hint','Activity '+(state.idx+1)+' of '+pack.activities.length+' · '+(a.required?'Required':'Extra practice')+' · about '+a.estimatedMinutes+' min'));
      card.appendChild(el('h2',null,a.title));
      (a.texts||[]).forEach(function(t){ var p=el('p',null,t.text); p.style.whiteSpace='pre-wrap'; card.appendChild(p); card.appendChild(el('p','hint','Source: '+t.sourceLabel)); });
      if(a.promptText) card.appendChild(el('p',null,a.promptText));
      if(a.requiresTeacher) card.appendChild(el('div','issue','This step needs your teacher.'));
      if(a.check){
        var c=a.check; card.appendChild(el('p',null,c.prompt));
        if(c.type==='SINGLE_CHOICE'){ (c.options||[]).forEach(function(o){ var lab=el('label',null,o.label); var inp=document.createElement('input'); inp.type='radio'; inp.name='ch-'+a.id; inp.checked=(state.ans[a.id]===o.id); inp.addEventListener('change',function(){ state.ans[a.id]=o.id; }); lab.insertBefore(inp,lab.firstChild); card.appendChild(lab); }); }
        if(c.type==='ORDER_SEQUENCE'){ var ids=state.ord[a.id]||c.items.map(function(i){return i.id;}); var ol=el('ol'); ids.forEach(function(id){ var it=c.items.find(function(x){return x.id===id;}); ol.appendChild(el('li',null,it?it.label:id)); }); card.appendChild(ol);
          ids.forEach(function(id,pos){ var it=c.items.find(function(x){return x.id===id;}); var b=document.createElement('button'); b.textContent='Move up: '+(it?it.label:id); b.className='secondary'; b.disabled=pos===0; b.addEventListener('click',function(){ var arr=(state.ord[a.id]||c.items.map(function(i){return i.id;})).slice(); var t2=arr[pos-1]; arr[pos-1]=arr[pos]; arr[pos]=t2; state.ord[a.id]=arr; render(); }); card.appendChild(b); card.appendChild(document.createTextNode(' ')); }); }
        if(c.type==='EXACT_NUMERIC'){ var inp2=document.createElement('input'); inp2.type='text'; inp2.placeholder='Your answer'; inp2.value=state.ans[a.id]||''; inp2.addEventListener('input',function(){ state.ans[a.id]=inp2.value; }); card.appendChild(el('label',null,'Your answer')); card.appendChild(inp2); }
        if(c.type==='HUMAN_CHECK'){ var bt=document.createElement('button'); bt.textContent='I tried this'; bt.className='secondary'; bt.addEventListener('click',function(){ state.prog[a.id].check.humanState='tried'; state.prog[a.id].visited=true; render(); }); card.appendChild(bt); var bh=document.createElement('button'); bh.textContent='I need some help'; bh.className='secondary'; bh.addEventListener('click',function(){ state.prog[a.id].check.humanState='needs_help'; state.prog[a.id].help=true; render(); }); card.appendChild(bh); }
        else { var bs=document.createElement('button'); bs.textContent='Check my answer'; bs.addEventListener('click',function(){ submit(a); }); card.appendChild(bs); card.appendChild(document.createTextNode(' '));
          if(c.hint){ var bh2=document.createElement('button'); bh2.textContent='Show hint'; bh2.className='secondary'; bh2.addEventListener('click',function(){ state.prog[a.id].check.hintBeforeFirst = state.prog[a.id].check.validAttempts===0; state.prog[a.id].check.anyHint=true; state.fb[a.id]='Hint: '+c.hint; render(); }); card.appendChild(bh2); card.appendChild(document.createTextNode(' ')); }
          if(c.allowReveal){ var br=document.createElement('button'); br.textContent='Show practice answer'; br.className='secondary'; br.addEventListener('click',function(){ state.prog[a.id].check.revealBeforeFirst = state.prog[a.id].check.validAttempts===0; state.prog[a.id].check.anyReveal=true; state.fb[a.id]='Practice key shown by your choice.'; state.prog[a.id].visited=true; render(); }); card.appendChild(br); } }
      } else { var bm=document.createElement('button'); bm.textContent='Mark as tried'; bm.addEventListener('click',function(){ state.prog[a.id].visited=true; render(); }); card.appendChild(bm); }
      if(state.fb[a.id]) card.appendChild(el('div','issue',state.fb[a.id]));
      var nav=document.createElement('p');
      var bp=document.createElement('button'); bp.textContent='Previous'; bp.className='secondary'; bp.disabled=state.idx===0; bp.addEventListener('click',function(){ state.idx--; render(); }); nav.appendChild(bp); nav.appendChild(document.createTextNode(' '));
      var bn=document.createElement('button'); bn.textContent='Next'; bn.className='secondary'; bn.disabled=state.idx>=pack.activities.length-1; bn.addEventListener('click',function(){ state.idx++; render(); }); nav.appendChild(bn); nav.appendChild(document.createTextNode(' '));
      var bk=document.createElement('button'); bk.textContent='Skip for now'; bk.className='secondary'; bk.addEventListener('click',function(){ state.prog[a.id].skipped=true; state.prog[a.id].visited=false; render(); }); nav.appendChild(bk);
      card.appendChild(nav);
      var tried=pack.activities.filter(function(x){ return state.prog[x.id].visited; }).length;
      card.appendChild(el('p','hint',tried+' of '+pack.activities.length+' activities tried. Estimates are guides, not countdowns.'));
      app.appendChild(card);
    }
    var fin=el('div','card'); fin.appendChild(el('h2',null,'Return your work'));
    fin.appendChild(el('p',null,'Download the small result file and give it to your teacher. It records only which activities you tried.'));
    var bf=document.createElement('button'); bf.textContent='Download result file';
    bf.addEventListener('click',function(){
      var entries=pack.activities.map(function(x){ return state.prog[x.id]; });
      var body={schemaVersion:1,appVersion:'0.1.0',packId:pack.packId,packHash:pack.packHash,resultId:'result_'+Date.now().toString(36),progress:entries};
      if(pack.token) body.token=pack.token;
      var sText=canon(body); var canonText=sText;
      if(window.crypto&&window.crypto.subtle&&window.isSecureContext){ window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonText)).then(function(buf){ body.resultHash=Array.prototype.map.call(new Uint8Array(buf),function(b){return b.toString(16).padStart(2,'0');}).join(''); download(JSON.stringify(body,null,2)); }); }
      else { body.resultHash='unavailable'; download(JSON.stringify(body,null,2)); }
    });
    fin.appendChild(bf);
    var bp2=document.createElement('button'); bp2.textContent='Print'; bp2.className='secondary'; bp2.addEventListener('click',function(){ window.print(); }); fin.appendChild(document.createTextNode(' ')); fin.appendChild(bp2);
    app.appendChild(fin);
    function download(text){ var url=URL.createObjectURL(new Blob([text],{type:'application/json'})); var a2=document.createElement('a'); a2.href=url; a2.download='rejoin-result.json'; document.body.appendChild(a2); a2.click(); a2.remove(); setTimeout(function(){URL.revokeObjectURL(url);},1000); }
  }
  render();
})();
<\/script>
</body></html>`;
}
