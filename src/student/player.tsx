import { useMemo, useState } from 'react';
import type { StudentPack } from '../core/recover/pack.js';
import { verifyPackHash } from '../core/recover/pack.js';
import { pupilReduce, initialPupilState, progressEntries, type PupilState, type PupilAction } from './controller.js';
import { APP_VERSION } from '../core/model/limits.js';
import { buildResult, type StudentResult } from '../core/reconnect/reconnect.js';

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function StudentPlayer({ pack, onResult }: { pack: StudentPack; onResult?: (r: StudentResult) => void }): React.JSX.Element {
  const [state, setState] = useState<PupilState>(() => initialPupilState(pack));
  const [hashOk, setHashOk] = useState<boolean | null>(null);
  const [resultJson, setResultJson] = useState<string | null>(null);
  const [resultObj, setResultObj] = useState<StudentResult | null>(null);

  useMemo(() => { void verifyPackHash(pack).then(setHashOk).catch(() => setHashOk(false)); }, [pack]);
  const dispatch = (a: PupilAction): void => setState((s) => pupilReduce(pack, s, a));
  const activities = pack.activities;
  const idx = state.idx;
  const current = activities[idx];
  const progress = state.progress;
  const answers = state.answers;
  const order = state.order;
  const feedback = state.feedback;
  const support = pack.planStatus === 'SUPPORT_NOTE' || pack.planStatus === 'COMPLETE_EMPTY';
  const tried = activities.filter((a) => progress[a.id]?.visited).length;
  const requiredTotal = activities.filter((a) => a.required).length;

  const finish = async (): Promise<void> => {
    const result = await buildResult(pack, progressEntries(pack, state), APP_VERSION);
    setResultObj(result);
    setResultJson(JSON.stringify(result, null, 2));
    onResult?.(result);
  };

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
          {current.check && (
            <div>
              <p><strong>{current.check.prompt}</strong></p>
              {current.check.type === 'SINGLE_CHOICE' && (
                <div role="radiogroup" aria-label="Answer choices">
                  {current.check.options?.map((o) => (
                    <label key={o.id} className="check-option">
                      <input type="radio" name={`choice-${current.id}`} checked={answers[current.id] === o.id}
                        onChange={() => dispatch({ type: 'answer', id: current.id, value: o.id })} />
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
                          dispatch({ type: 'order', id: current.id, ids: arr });
                        }}>Up</button>{' '}
                      <button type="button" className="secondary" aria-label={`Move ${current.check!.items?.find((i) => i.id === itemId)?.label} down`}
                        disabled={pos === (order[current.id]?.length ?? current.check!.items!.length) - 1}
                        onClick={() => {
                          const arr = [...(order[current.id] ?? current.check!.items!.map((i) => i.id))];
                          [arr[pos + 1], arr[pos]] = [arr[pos]!, arr[pos + 1]!];
                          dispatch({ type: 'order', id: current.id, ids: arr });
                        }}>Down</button>
                    </span>
                  ))}
                </div>
              )}
              {current.check.type === 'EXACT_NUMERIC' && (
                <div>
                  <label htmlFor={`num-${current.id}`}>Your answer (integer, decimal with a dot, or fraction)</label>
                  <input id={`num-${current.id}`} inputMode="text" value={answers[current.id] ?? ''}
                    onChange={(e) => dispatch({ type: 'answer', id: current.id, value: e.target.value })} />
                </div>
              )}
              {current.check.type === 'HUMAN_CHECK' && (
                <div>
                  <button type="button" className="secondary" onClick={() => dispatch({ type: 'human', state: 'tried' })}>I tried this</button>{' '}
                  <button type="button" className="secondary" onClick={() => dispatch({ type: 'human', state: 'needs_help' })}>I need some help</button>
                  <p className="hint">Your teacher will talk through this with you. Nothing is scored here.</p>
                </div>
              )}
              {current.check.type !== 'HUMAN_CHECK' && (
                <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => dispatch({ type: 'submit' })}>Check my answer</button>
                  {current.check.hint && <button type="button" className="secondary" onClick={() => dispatch({ type: 'hint' })}>Show hint</button>}
                  {current.check.allowReveal && <button type="button" className="secondary" onClick={() => dispatch({ type: 'reveal' })}>Show practice answer</button>}
                </p>
              )}
              {feedback[current.id] && <div className={(feedback[current.id] ?? '').startsWith('Matched') ? 'success-box' : 'issue'} role="status">{feedback[current.id]}</div>}
            </div>
          )}
          {!current.check && (
            <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => dispatch({ type: 'markTried' })}>Mark as tried</button>
              <button type="button" className="secondary" onClick={() => dispatch({ type: 'needHelp' })}>I need some help</button>
            </p>
          )}
          <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="secondary" disabled={idx === 0} onClick={() => dispatch({ type: 'goto', idx: idx - 1 })}>Previous</button>
            <button type="button" className="secondary" disabled={idx >= activities.length - 1} onClick={() => dispatch({ type: 'goto', idx: idx + 1 })}>Next</button>
            <button type="button" className="secondary" onClick={() => dispatch({ type: 'skip' })}>Skip for now</button>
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
