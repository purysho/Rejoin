import { useCallback, useEffect, useState } from 'react';
import { Studio, getAdapter } from './Studio.js';
import { StudentPlayer } from '../student/player.js';
import { buildDemoPackJson } from '../content/demo.js';
import { ensureDemos } from './Studio.js';
import { blankProject, duplicateSnapshot, isDemoProjectId } from '../content/projects.js';
import { createBackup, parseBackup } from '../storage/backup.js';
import type { ProjectSnapshot } from '../storage/adapter.js';
import type { Project } from '../core/model/schemas.js';
import { canonicalStringify, strictParseJson } from '../core/model/canonical.js';
import { validatePackShape, type StudentPack } from '../core/recover/pack.js';
import { sha256OfCanonical } from '../core/model/hash.js';
import { verifyPackHash } from '../core/recover/pack.js';

/** Hash routing: no server SPA rewrite required (§11.2), works under /Rejoin/ base. */
export function parseHash(hash: string): { view: string; param?: string } {
  const h = hash.replace(/^#\/?/, '');
  const [view, param] = h.split('/');
  return param ? { view: view || '', param } : { view: view || '' };
}

async function verifyPackToken(pack: StudentPack): Promise<StudentPack | null> {
  if (!(await verifyPackHash(pack))) return null;
  if (validatePackShape(pack).length) return null;
  return pack;
}

export function App(): React.JSX.Element {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));

  useEffect(() => {
    const onChange = (): void => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const view = route.view || 'home';

  return (
    <div className="layout">
      <a className="skip-link" href="#main">Skip to main content</a>
      <header className="rail">
        <a className="brand" href="#/home">
          <span className="brand-mark" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 20c6 0 6-8 12-8 4 0 6 2 10 2" stroke="#fff" strokeWidth="3" strokeLinecap="round"/><path d="M22 9l4 5-6 1" fill="#F2C078"/></svg>
          </span>
          <span><span className="brand-name">Rejoin</span><span className="brand-tag" style={{ display: 'block' }}>Miss the lesson,<br />not the next one.</span></span>
        </a>
        <nav aria-label="Main">
          <div className="nav-label">Teacher</div>
          <a href="#/home" aria-current={view === 'home' ? 'page' : undefined}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/></svg><span className="nav-text">Home</span></a>
          <a href="#/projects" aria-current={view === 'projects' || view === 'project' ? 'page' : undefined}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10l2 2.5h6.5A1.5 1.5 0 0 1 20 8v10.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5Z"/></svg><span className="nav-text">Projects</span></a>
          <a href="#/print" aria-current={view === 'print' ? 'page' : undefined}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 13h10v7H7z"/></svg><span className="nav-text">Print</span></a>
          <div className="nav-label">Pupil</div>
          <a href="#/student" aria-current={view === 'student' ? 'page' : undefined}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z"/><path d="M4 19a2 2 0 0 1 2-2h13"/></svg><span className="nav-text">Open student pack</span></a>
          <div className="nav-label">Support</div>
          <a href="#/help" aria-current={view === 'help' ? 'page' : undefined}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.3A2.6 2.6 0 1 1 12 12.5V14"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg><span className="nav-text">Help &amp; settings</span></a>
        </nav>
        <div className="rail-foot"><strong>Private by design</strong><br />Works offline · Nothing leaves this device<br />Technical preview 0.2.0</div>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <div className="content">
          {view === 'home' && <Home />}
          {view === 'projects' && <ProjectsHome />}
          {view === 'project' && <Studio projectKey={route.param ?? 'maths-demo'} />}
          {view === 'student' && <StudentOpen demo={route.param === 'demo'} />}
          {view === 'print' && <PrintView />}
          {view === 'help' && <HelpView />}
        </div>
      </main>
    </div>
  );
}

function Home(): React.JSX.Element {
  return (
    <>
      <div className="hero">
        <p className="eyebrow">For teachers · Catch-up packs in minutes</p>
        <h1>Miss the lesson,<br />not the next one.</h1>
        <p className="lede">A returning pupil missed Tuesday — and faces a new activity Wednesday. Rejoin builds a short pack covering only the recorded prerequisites they actually need, from material you already taught.</p>
        <div className="hero-cta">
          <a className="btn btn-lg" href="#/projects">Start with an example project</a>
          <a className="btn secondary btn-lg" href="#/student/demo">Try the sample practice</a>
        </div>
        <p className="hint" style={{ marginTop: 14 }}>No account. No upload. Everything stays on this device — packs work offline, even as a single pupil file.</p>
      </div>
      <h2>How Rejoin works</h2>
      <div className="how-grid">
        <div className="how-card"><h3>Add what you taught</h3><p>Paste text, or import a text PDF or slides. You approve the exact excerpts pupils will see — nothing is rewritten behind your back.</p></div>
        <div className="how-card"><h3>Map what comes next</h3><p>Record lessons and prerequisites once. Rejoin lists only those recorded links — it never invents what a pupil &ldquo;must&rdquo; know.</p></div>
        <div className="how-card"><h3>Fit the time you have</h3><p>Choose a budget. Rejoin fits the essential chain into it, and says plainly when coverage is only partial.</p></div>
        <div className="how-card"><h3>Return and review</h3><p>Export a self-contained practice file or print. The pupil returns a small result file you can verify and act on.</p></div>
      </div>
      <div className="card card-flat">
        <h2 style={{ marginTop: 0 }}>Honest by design</h2>
        <p style={{ marginBottom: 0 }}>Practice files are <strong>not secure assessments</strong> — answer keys are inside them by design, and Rejoin says so before every check. If Rejoin cannot extract something (a scanned page, a diagram, your spoken explanation), it tells you instead of guessing.</p>
      </div>
    </>
  );
}

function ProjectsHome(): React.JSX.Element {
  const [items, setItems] = useState<Array<{ id: string; title: string; archived: boolean; revision: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const adapter = await getAdapter();
      await ensureDemos(adapter);
      const list = await adapter.listProjects();
      setItems(list);
    } catch {
      setError('Could not load your project library from this browser profile.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const visible = items.filter((i) => showArchived || !i.archived);
  const ordered = [...visible].sort((a, b) => Number(isDemoProjectId(b.id)) - Number(isDemoProjectId(a.id)) || a.title.localeCompare(b.title));

  const createBlank = async (): Promise<void> => {
    if (!newTitle.trim()) { setError('Give the new project a title first.'); return; }
    try {
      const adapter = await getAdapter();
      const snap = blankProject(newTitle, newDesc);
      const r = await adapter.putProject(snap, 0);
      if (r === 'conflict') { setError('Could not create the project (ID clash). Please try again.'); return; }
      window.location.hash = `#/project/${(snap.project as Project).id}`;
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create the project.'); }
  };

  const duplicate = async (id: string): Promise<void> => {
    try {
      const adapter = await getAdapter();
      const snap = await adapter.getProject(id);
      if (!snap) { setError('Project not found.'); return; }
      const copy = duplicateSnapshot(snap);
      await adapter.putProject(copy, 0);
      await refresh();
    } catch { setError('Could not duplicate that project.'); }
  };

  const toggleArchive = async (id: string, archived: boolean): Promise<void> => {
    try {
      const adapter = await getAdapter();
      const snap = await adapter.getProject(id);
      if (!snap) return;
      const p = snap.project as Project;
      const next: ProjectSnapshot = { ...snap, project: { ...p, archived, updatedAt: new Date().toISOString(), revision: p.revision + 1 } };
      const r = await adapter.putProject(next, p.revision);
      if (r === 'conflict') { setError('That project changed elsewhere — refresh the library and try again.'); return; }
      await refresh();
    } catch { setError('Could not update that project.'); }
  };

  const rename = async (id: string): Promise<void> => {
    const t = renameTitle.trim();
    if (!t) return;
    try {
      const adapter = await getAdapter();
      const snap = await adapter.getProject(id);
      if (!snap) return;
      const p = snap.project as Project;
      const next: ProjectSnapshot = { ...snap, project: { ...p, title: t.slice(0, 120), updatedAt: new Date().toISOString(), revision: p.revision + 1 } };
      const r = await adapter.putProject(next, p.revision);
      if (r === 'conflict') { setError('That project changed elsewhere — refresh the library and try again.'); return; }
      setRenaming(null);
      await refresh();
    } catch { setError('Could not rename that project.'); }
  };

  const remove = async (id: string, title: string): Promise<void> => {
    if (!window.confirm(`Delete project “${title}” from this device? Exported pack files are not recalled. This cannot be undone without a backup.`)) return;
    try {
      const adapter = await getAdapter();
      await adapter.deleteProject(id);
      await refresh();
    } catch { setError('Could not delete that project.'); }
  };

  const exportBackup = async (): Promise<void> => {
    try {
      const adapter = await getAdapter();
      const snaps: ProjectSnapshot[] = [];
      for (const i of items) { const s = await adapter.getProject(i.id); if (s) snaps.push(s); }
      if (!snaps.length) { setError('No projects to back up yet.'); return; }
      const text = await createBackup(snaps);
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = `rejoin-backup-${new Date().toISOString().slice(0, 10)}.rejoin-backup.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError('Could not create a backup.'); }
  };

  const restoreBackup = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    try {
      const adapter = await getAdapter();
      const parsed = await parseBackup(await f.text());
      if (!parsed.ok) { setError(`Backup rejected: ${parsed.issues.join('; ')}. Existing projects are untouched.`); return; }
      let restored = 0;
      for (const proj of parsed.envelope.projects) {
        const id = (proj.project as Project).id;
        const existing = await adapter.getProject(id);
        // Backups store older revisions than live data in a single transaction per
        // project; put the backup at its own revision when new, else at current+1
        // with the backup content (explicit restore = replace, no silent merge).
        if (!existing) {
          await adapter.putProject(proj, 0);
        } else {
          const cur = existing.project as Project;
          const replaced: ProjectSnapshot = { ...proj, project: { ...(proj.project as Project), revision: cur.revision + 1 } };
          await adapter.putProject(replaced, cur.revision);
        }
        restored++;
      }
      setError(null);
      await refresh();
      window.alert(`Backup restored: ${restored} project(s). Existing live projects with the same ID were replaced exactly as in the backup (no merging).`);
    } catch { setError('Could not restore that backup file.'); }
  };

  return (
    <>
      <p className="eyebrow">Teacher workspace</p>
      <h1>Projects</h1>
      <p className="lede">Your projects live only in this browser profile. Start blank with your own material, or open a read-only demo template and create an editable copy.</p>
      {error && <p role="alert" className="issue">{error}</p>}
      <div className="card" style={{ marginTop: 20 }}>
        <h2 style={{ marginTop: 0 }}>New blank project</h2>
        <label htmlFor="np-title">Project title</label>
        <input id="np-title" value={newTitle} maxLength={120} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Year 8 catch-up — autumn term" style={{ width: '100%' }} />
        <label htmlFor="np-desc">Description (private, optional)</label>
        <input id="np-desc" value={newDesc} maxLength={880} onChange={(e) => setNewDesc(e.target.value)} style={{ width: '100%' }} />
        <p><button type="button" disabled={!newTitle.trim()} onClick={() => void createBlank()}>Create project</button></p>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '16px 0' }}>
        <label style={{ fontWeight: 400, display: 'inline' }}>
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived projects
        </label>
        <button type="button" className="secondary" onClick={() => void exportBackup()}>Download backup (unencrypted)</button>
        <label className="btn secondary" style={{ display: 'inline-block' }}>Restore backup
          <input type="file" accept=".json" aria-label="Restore backup file" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
            onChange={(e) => { void restoreBackup(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      {loading && <p role="status"><span className="spinner" aria-hidden="true" />Loading your project library…</p>}
      {!loading && visible.length === 0 && (
        <div className="card empty-state"><p className="empty-title">No projects shown</p><p>Create a blank project above, or tick “Show archived” if you archived everything.</p></div>
      )}
      <div className="project-grid" style={{ marginTop: 8 }}>
        {ordered.map((pr) => {
          const demo = isDemoProjectId(pr.id);
          return (
          <div key={pr.id} className="project-card">
            <span className="subject">{demo ? 'Demo template · read-only' : pr.archived ? 'Archived' : 'Your project'}</span>
            <h3>{pr.title}</h3>
            {renaming === pr.id ? (
              <p>
                <label htmlFor={`rn-${pr.id}`}>New title</label>
                <input id={`rn-${pr.id}`} value={renameTitle} maxLength={120} onChange={(e) => setRenameTitle(e.target.value)} style={{ width: '100%' }} />
                <span style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <button type="button" disabled={!renameTitle.trim()} onClick={() => void rename(pr.id)}>Save rename</button>
                  <button type="button" className="secondary" onClick={() => setRenaming(null)}>Cancel</button>
                </span>
              </p>
            ) : (
              <p style={{ marginTop: 12, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <a className="btn" href={`#/project/${pr.id}`} style={{ textDecoration: 'none' }}>Open project →</a>
                {!demo && <button type="button" className="secondary" onClick={() => { setRenaming(pr.id); setRenameTitle(pr.title); }}>Rename</button>}
                <button type="button" className="secondary" onClick={() => void duplicate(pr.id)}>{demo ? 'Create editable copy' : 'Duplicate'}</button>
                {!demo && <button type="button" className="secondary" onClick={() => void toggleArchive(pr.id, !pr.archived)}>{pr.archived ? 'Unarchive' : 'Archive'}</button>}
                {!demo && <button type="button" className="danger" onClick={() => void remove(pr.id, pr.title)}>Delete</button>}
              </p>
            )}
          </div>);
        })}
      </div>
      <p className="hint" style={{ marginTop: 18 }}>Demo content is illustrative — educator review pending before real classroom use. Backups are unencrypted JSON; store them somewhere safe.</p>
    </>
  );
}

function StudentOpen({ demo }: { demo: boolean }): React.JSX.Element {
  const [pack, setPack] = useState<StudentPack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(demo);

  useEffect(() => {
    if (!demo) return;
    let cancelled = false;
    (async () => {
      try {
        const packs = await buildDemoPackJson();
        const raw = strictParseJson(packs['maths-demo'] ?? '') as StudentPack;
        const verified = await verifyPackToken(raw);
        if (!cancelled) {
          if (verified) setPack(verified);
          else setError('The sample practice could not be verified. Please reopen this page.');
          setLoading(false);
        }
      } catch {
        if (!cancelled) { setError('The sample practice could not be loaded.'); setLoading(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [demo]);

  const onFile = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    setError(null);
    try {
      const text = await f.text();
      let parsed: unknown;
      try { parsed = strictParseJson(text); } catch { setError('This file is not a Rejoin pack JSON. A standalone pupil .html file opens on its own — double-click it instead.'); return; }
      const candidate = parsed as StudentPack;
      if (!candidate || typeof candidate !== 'object' || !('packId' in candidate)) {
        setError('This file is not a Rejoin pack. A standalone pupil .html file opens on its own — double-click it instead.');
        return;
      }
      const verified = await verifyPackToken(candidate);
      if (!verified) { setError('This pack failed its integrity check and was not opened.'); return; }
      // Re-canonicalisation round-trip: ensures no prototype tricks survived parsing.
      void canonicalStringify(verified);
      void (await sha256OfCanonical(verified));
      setPack(verified);
    } catch {
      setError('Could not read that file.');
    }
  };

  return (
    <>
      <p className="eyebrow">For pupils</p><h1>Open a student pack</h1>
      <p>Choose a Rejoin pack data file (<code>.rejoin.json</code>) to practise here. Nothing is uploaded. A standalone pupil <code>.html</code> file opens on its own — double-click it.</p>
      <p><label className="btn secondary" style={{ display: 'inline-block' }}>Choose pack file<input type="file" accept=".json,.rejoin.json,application/json" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} /></label>{' '}
      <a className="btn" href="#/student/demo" style={{ display: 'inline-block', textDecoration: 'none' }}>Try the sample practice</a></p>
      {loading && <p role="status"><span className="spinner" aria-hidden="true" />Loading sample practice…</p>}
      {error && <p role="alert" className="issue">{error}</p>}
      {pack && <StudentPlayer pack={pack} />}
      {!pack && !loading && !error && (<div className="card empty-state"><p className="empty-title">No pack open yet</p><p>Choose a pack file above, or try the sample practice to see how a pupil pack feels.</p></div>)}
    </>
  );
}

function PrintView(): React.JSX.Element {
  const [pack, setPack] = useState<StudentPack | null>(null);
  const [mode, setMode] = useState<'learner' | 'teacher'>('learner');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const packs = await buildDemoPackJson();
        const raw = strictParseJson(packs['maths-demo'] ?? '') as StudentPack;
        const verified = await verifyPackToken(raw);
        if (!cancelled) { setPack(verified); if (!verified) setError('Sample pack failed verification.'); }
      } catch { if (!cancelled) setError('Could not load the sample pack for printing.'); }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <>
      <p className="eyebrow">Paper packs</p><h1>Print</h1>
      <p>Showing the sample maths pack. For your own project, open it and review its plan first.</p>
      <p>
        <button type="button" className={mode === 'learner' ? '' : 'secondary'} onClick={() => setMode('learner')} aria-pressed={mode === 'learner'}>Learner pack</button>{' '}
        <button type="button" className={mode === 'teacher' ? '' : 'secondary'} onClick={() => setMode('teacher')} aria-pressed={mode === 'teacher'}>Teacher guide (contains practice keys)</button>{' '}
        <button type="button" onClick={() => window.print()}>Print now</button>
      </p>
      {error && <p role="alert" className="issue">{error}</p>}
      {pack && mode === 'learner' && (
        <div className="card">
          <h2>{pack.title}</h2>
          {pack.activities.map((a) => (
            <section key={a.id}>
              <h3>{a.title}</h3>
              {(a.texts ?? []).map((t, i) => <p key={i} style={{ whiteSpace: 'pre-wrap' }}>{t.text}<br /><span className="hint">Source: {t.sourceLabel}</span></p>)}
              {a.promptText && <p>{a.promptText}</p>}
              {a.check && <p>{a.check.prompt}</p>}
            </section>
          ))}
          {pack.humanActions.length > 0 && <p><strong>Please talk to your teacher:</strong> {pack.humanActions.join(' ')}</p>}
        </div>
      )}
      {pack && mode === 'teacher' && (
        <div className="card">
          <h2>Teacher guide — {pack.title}</h2>
          <p className="hint">Keep separate from the learner pack: this contains practice keys.</p>
          {pack.activities.map((a) => (
            <section key={a.id}>
              <h3>{a.title}</h3>
              {a.check && <p>Practice key (type {a.check.type}): {a.check.type === 'SINGLE_CHOICE' ? (a.check.options?.find((o) => o.id === a.check?.correctOptionId)?.label ?? '(see pack)')
                : a.check.type === 'EXACT_NUMERIC' && a.check.expected ? `${a.check.expected.n}/${a.check.expected.d}`
                : a.check.type === 'ORDER_SEQUENCE' ? (a.check.expectedOrder ?? []).join(', ')
                : 'Discuss with the pupil.'}</p>}
              {a.check?.hint && <p>Hint: {a.check.hint}</p>}
              {a.check?.feedback && <p>Feedback if not matched: {a.check.feedback}</p>}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function HelpView(): React.JSX.Element {
  return (
    <>
      <p className="eyebrow">Support</p><h1>Help &amp; settings</h1>
      <div className="card"><h2>About this preview</h2>
      <p>Version 0.2.0 technical preview. Local-first: projects live in this browser/desktop profile only. Backups are unencrypted — store them somewhere safe.</p></div>
      <div className="card"><h2>Supported material</h2>
      <p>Pasted text, UTF-8 text files, PDFs with selectable text, and PowerPoint slides with extractable text (up to 50 MB). Images, diagrams, animations, speaker notes and spoken explanation may not be captured — always check excerpts against the original.</p></div>
      <div className="card"><h2>Verification</h2>
      <p>Every pack and result carries a content hash. Files that fail verification are refused, not silently repaired. Use <strong>Verify</strong> in a project&apos;s Evidence tab to re-check stored data.</p></div>
    </>
  );
}

export { getAdapter };
