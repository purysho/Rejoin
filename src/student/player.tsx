import { useMemo, useState } from 'react';
import type { StudentPack, PackActivity } from '../core/recover/pack.js';
import { verifyPackHash } from '../core/recover/pack.js';
import { emptyCheckProgress, submitCheck, type ActivityProgress, type CheckProgress } from '../core/verify/reducer.js';
import { parseExactNumeric, rationalsEqual } from '../core/verify/rational.js';
import type { Check } from '../core/model/schemas.js';
import { buildResult, type StudentResult } from '../core/reconnect/reconnect.js';

function packCheckToDomain(a: PackActivity): Check | null {
  if (!a.check) return null;
  const c = a.check;
  return {
    id: c.id, revision: 1, projectId: 'pack', objectiveId: 'pack',
    prompt: c.prompt, type: c.type,
    ...(c.options ? { options: c.options.map((o) => ({ id: o.id, label: o.label, ...(o.feedback !== undefined ? { feedback: o.feedback } : {}) })) } : {}),
    ...(c.correctOptionId !== undefined ? { correctOptionId: c.correctOptionId } : {}),
    ...(c.items ? { items: c.items } : {}),
    ...(c.expectedOrder ? { expectedOrder: c.expectedOrder } : {}),
    ...(c.expected ? { expectedRational: c.expected } : {}),
    ...(c.hint !== undefined ? { hint: c.hint } : {}),
    ...(c.feedback !== undefined ? { feedback: c.feedback } : {}),
    allowReveal: c.allowReveal, approvedRevision: 1, modifiedAt: '',
  };
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function StudentPlayer({ pack, onResult }: { pack: StudentPack; onResult?: (r: StudentResult) => void }): React.JSX.Element {
  const [idx, setIdx] = useState(0);
  const [progress, setProgress] = useState<Record<string, ActivityProgress>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<Record<string, string[]>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [hintsUsed, setHintsUsed] = useState<Record<string, boolean>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [hashOk, setHashOk] = useState<boolean | null>(null);
  const [resultJson, setResultJson] = useState<string | null>(null);
  const [resultObj, setResultObj] = useState<StudentResult | null>(null);

  useMemo(() => { void verifyPackHash(pack).then(setHashOk).catch(() => setHashOk(false)); }, [pack]);
  const activities = pack.activities;
  const current = activities[idx];
  const support = pack.planStatus === 'SUPPORT_NOTE' || pack.planStatus === 'COMPLETE_EMPTY';

  const tried = activities.filter((a) => progress[a.id]?.visited).length;
  const requiredTotal = activities.filter((a) => a.required).length;

  const setAct = (id: string, patch: Partial<ActivityProgress>): void => {
    setProgress((prev) => {
      const base: ActivityProgress = prev[id] ?? { activityId: id, visited: false, skipped: false, help: false };
      return { ...prev, [id]: { ...base, ...patch, skipped: patch.skipped ?? (patch.visited ? false : base.skipped) } };
    });
  };

  const domainCheck = current ? packCheckToDomain(current) : null;

  const submit = (): void => {
    if (!current || !domainCheck) return;
    const cp: CheckProgress = progress[current.id]?.check ?? emptyCheckProgress(current.check!.id);
    const hintUsed = hintsUsed[current.id] === true;
    const answer: { selectedOptionId?: string; orderIds?: string[]; numericText?: string } = current.check!.type === 'SINGLE_CHOICE'
      ? { selectedOptionId: answers[current.id] ?? '' }
      : current.check!.type === 'ORDER_SEQUENCE'
        ? { orderIds: order[current.id] ?? current.check!.items?.map((i) => i.id) ?? [] }
        : { numericText: answers[current.id] ?? '' };
    const r = submitCheck(domainCheck, cp, answer, { hintUsedBefore: hintUsed, anyHint: hintUsed, revealUsedBefore: revealed[current.id] === true, anyReveal: revealed[current.id] === true });
    if (r.ok) {
      setFeedback((f) => ({ ...f, [current.id]: r.matched ? 'Matched the practice key. Well done — this is practice, not a grade.' : (r.feedback ?? 'Not yet.') }));
      setAct(current.id, { visited: true, check: r.progress });
    } else {
      setFeedback((f) => ({ ...f, [current.id]: r.message }));
      if (r.code !== 'INVALID_INPUT') setAct(current.id, { visited: true, check: r.progress });
    }
  };

  const reveal = (): void => {
    if (!current?.check) return;
    setRevealed((r) => ({ ...r, [current.id]: true }));
    const c = current.check;
    const key = c.type === 'SINGLE_CHOICE' ? `Correct choice: ${c.options?.find((o) => o.id === c.correctOptionId)?.label ?? ''}`
      : c.type === 'ORDER_SEQUENCE' ? `Order: ${(c.expectedOrder ?? []).map((id) => c.items?.find((i) => i.id === id)?.label ?? id).join(' → ')}`
      : c.type === 'EXACT_NUMERIC' && c.expected ? `Answer: ${c.expected.d === '1' ? c.expected.n : `${c.expected.n}/${c.expected.d}`}`
      : 'Discuss this with your teacher.';
    setFeedback((f) => ({ ...f, [current.id]: `Practice key — ${key}` }));
    // Reveal counts as assistance on a future first attempt (reducer handles via opts);
    // if no attempt yet, record progress shell without inventing an attempt by leaving check absent
    // but marking anyReveal through a zero-attempt progress would violate invariants, so only flag visited.
    setAct(current.id, { visited: true });
  };

  const finish = async (): Promise<void> => {
    const entries: ActivityProgress[] = activities.map((a) => progress[a.id] ?? { activityId: a.id, visited: false, skipped: false, help: false });
    const result = await buildResult(pack, entries, '0.1.0');
    setResultObj(result);
    setResultJson(JSON.stringify(result, null, 2));
    onResult?.(result);
  };

  const numericCheck = (a: PackActivity): boolean => {
    const id = a.check!.id;
    const d = packCheckToDomain(a);
    if (!d?.expectedRational) return false;
    const p = parseExactNumeric(answers[id] ?? '');
    return p.ok && rationalsEqual(p.value, { n: BigInt(d.expectedRational.n), d: BigInt(d.expectedRational.d) });
  };
  void numericCheck;

  return (
    <div className="student-body">
      <p className="eyebrow">Your practice pack</p>
      <h1>{pack.title}</h1>
      <p className="hint">About {pack.estimatedMinutes} minutes · {pack.planStatus === 'COMPLETE' ? 'Complete catch-up' : pack.planStatus === 'PARTIAL' ? 'Partial — some items need your teacher' : 'Support note'} · Practice only, not a grade</p>
      <div className="progress-track" role="progressbar" aria-valuenow={activities.length ? Math.round((tried / activities.length) * 100) : 0} aria-valuemin={0} aria-valuemax={100} aria-label="Pack progress"><div className="progress-fill" style={{ width: `${activities.length ? Math.round((tried / activities.length) * 100) : 0}%` }} /></div>
      {hashOk === false && <div className="issue" role="alert">This pack file looks damaged or altered (hash mismatch). Practise may still work, but your teacher may not be able to match the result file.</div>}
      {pack.humanActions.length > 0 && (
        <div className="card"><h2>Please talk to your teacher</h2><ul>{pack.humanActions.map((h, i) => <li key={i}>{h}</li>)}</ul></div>
      )}
      {support && activities.length === 0 && (
        <div className="card"><p>There is nothing to practise in this file right now. That is deliberate — your teacher will help you in person.</p></div>
      )}
      {current && (
        <article className="card" aria-label={`Activity ${idx + 1} of ${activities.length}`}>
          <p className="progress-text">Activity {idx + 1} of {activities.length} · {current.required ? 'Required' : 'Extra practice'} · about {current.estimatedMinutes} min</p>
          <h2>{current.title}</h2>
          {current.texts?.map((t, i) => (
            <div key={i}>
              <p className="serif" style={{ whiteSpace: 'pre-wrap' }}>{t.text}</p>
              <p className="hint">Source: {t.sourceLabel}</p>
            </div>
          ))}
          {current.promptText && <p style={{ whiteSpace: 'pre-wrap' }}>{current.promptText}</p>}
          {current.requiresTeacher && <div className="issue">This step needs your teacher. Ask when you are back in class.</div>}
          {current.check && domainCheck && (
            <div>
              <p><strong>{current.check.prompt}</strong></p>
              {current.check.type === 'SINGLE_CHOICE' && (
                <div role="radiogroup" aria-label="Answer choices">
                  {current.check.options?.map((o) => (
                    <label key={o.id} className="check-option">
                      <input type="radio" name={`choice-${current.id}`} checked={answers[current.id] === o.id}
                        onChange={() => setAnswers((a) => ({ ...a, [current.id]: o.id }))} />
                      {o.label}
                    </label>
                  ))}
                </div>
              )}
              {current.check.type === 'ORDER_SEQUENCE' && (
                <ol>
                  {(order[current.id] ?? current.check.items?.map((i) => i.id) ?? []).map((itemId) => {
                    const item = current.check!.items?.find((i) => i.id === itemId);
                    return <li key={itemId} className="serif">{item?.label}</li>;
                  })}
                </ol>
              )}
              {current.check.type === 'ORDER_SEQUENCE' && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(order[current.id] ?? current.check.items?.map((i) => i.id) ?? []).map((itemId, pos) => (
                    <span key={itemId}>
                      <button type="button" className="secondary" aria-label={`Move ${current.check!.items?.find((i) => i.id === itemId)?.label} up`}
                        disabled={pos === 0}
                        onClick={() => {
                          const arr = [...(order[current.id] ?? current.check!.items!.map((i) => i.id))];
                          [arr[pos - 1], arr[pos]] = [arr[pos]!, arr[pos - 1]!];
                          setOrder((o) => ({ ...o, [current.id]: arr }));
                        }}>Up</button>{' '}
                      <button type="button" className="secondary" aria-label={`Move ${current.check!.items?.find((i) => i.id === itemId)?.label} down`}
                        disabled={pos === (order[current.id]?.length ?? current.check!.items!.length) - 1}
                        onClick={() => {
                          const arr = [...(order[current.id] ?? current.check!.items!.map((i) => i.id))];
                          [arr[pos + 1], arr[pos]] = [arr[pos]!, arr[pos + 1]!];
                          setOrder((o) => ({ ...o, [current.id]: arr }));
                        }}>Down</button>
                    </span>
                  ))}
                </div>
              )}
              {current.check.type === 'EXACT_NUMERIC' && (
                <div>
                  <label htmlFor={`num-${current.id}`}>Your answer (integer, decimal with a dot, or fraction)</label>
                  <input id={`num-${current.id}`} inputMode="text" value={answers[current.id] ?? ''}
                    onChange={(e) => setAnswers((a) => ({ ...a, [current.id]: e.target.value }))} />
                </div>
              )}
              {current.check.type === 'HUMAN_CHECK' && (
                <div>
                  <button type="button" className="secondary" onClick={() => setAct(current.id, { visited: true, check: { ...emptyCheckProgress(current.check!.id), humanState: 'tried' } })}>I tried this</button>{' '}
                  <button type="button" className="secondary" onClick={() => setAct(current.id, { visited: false, skipped: false, help: true, check: { ...emptyCheckProgress(current.check!.id), humanState: 'needs_help' } })}>I need some help</button>
                  <p className="hint">Your teacher will talk through this with you. Nothing is scored here.</p>
                </div>
              )}
              {current.check.type !== 'HUMAN_CHECK' && (
                <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={submit}>Check my answer</button>
                  {current.check.hint && <button type="button" className="secondary" onClick={() => { setHintsUsed((h) => ({ ...h, [current.id]: true })); setFeedback((f) => ({ ...f, [current.id]: `Hint: ${current.check!.hint}` })); }}>Show hint</button>}
                  {current.check.allowReveal && <button type="button" className="secondary" onClick={reveal}>Show practice answer</button>}
                </p>
              )}
              {feedback[current.id] && <div className={(feedback[current.id] ?? '').startsWith('Matched') ? 'success-box' : 'issue'} role="status">{feedback[current.id]}</div>}
            </div>
          )}
          {!current.check && (
            <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setAct(current.id, { visited: true })}>Mark as tried</button>
              <button type="button" className="secondary" onClick={() => setAct(current.id, { visited: false, help: true })}>I need some help</button>
            </p>
          )}
          <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="secondary" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>Previous</button>
            <button type="button" className="secondary" disabled={idx >= activities.length - 1} onClick={() => setIdx(idx + 1)}>Next</button>
            <button type="button" className="secondary" onClick={() => setAct(current.id, { visited: false, skipped: true })}>Skip for now</button>
          </p>
          <p className="hint" aria-live="polite">{tried} of {activities.length} activities tried ({activities.filter((a) => a.required && progress[a.id]?.visited).length} of {requiredTotal} required). Estimates are guides, not countdowns.</p>
        </article>
      )}
      {activities.length > 0 && (
        <div className="card">
          <h2>Return your work</h2>
          <p>When you are finished (or pausing), download the small result file and give it to your teacher — on paper, by school systems, or however your teacher asks. It records only which activities you tried, not grades.</p>
          <button type="button" onClick={() => void finish()}>Prepare result file</button>
          {resultJson && (
            <>
              <p style={{ marginTop: 12 }}>
                <button type="button" onClick={() => downloadText(`rejoin-result-${resultObj?.resultId ?? 'result'}.json`, resultJson)}>Download result file</button>{' '}
                <button type="button" className="secondary" onClick={() => downloadText(`rejoin-result-${resultObj?.resultId ?? 'result'}.txt`, resultJson, 'text/plain')}>Download as text</button>
              </p>
              <details><summary>See result contents</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{resultJson}</pre></details>
            </>
          )}
          <p><button type="button" className="secondary" onClick={() => window.print()}>Print this pack</button></p>
        </div>
      )}
    </div>
  );
}
