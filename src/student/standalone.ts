/**
 * Framework-free standalone pupil entry. Bundled with esbuild into a single
 * inline <script> for the exported standalone .html file (file:// safe: no
 * modules, no fetch, no storage). ALL pupil semantics come from the shared
 * controller (pupilReduce) and core result builder — the same code the
 * hosted React player uses — so behaviour cannot drift.
 */
import { pupilReduce, initialPupilState, progressEntries, type PupilState } from './controller.js';
import { buildResult } from '../core/reconnect/reconnect.js';
import { verifyPackHash } from '../core/recover/pack.js';
import { APP_VERSION } from '../core/model/limits.js';
import type { StudentPack } from '../core/recover/pack.js';

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function boot(): void {
  const app = document.getElementById('app');
  const packEl = document.getElementById('pack');
  if (!app) return;
  if (!packEl) {
    app.textContent = '';
    const card = el('div', 'card');
    card.appendChild(el('h1', undefined, 'Rejoin practice'));
    card.appendChild(el('p', undefined, 'This is the student template shell. A complete pupil file is created by your teacher when they download a standalone pupil page — that file opens directly from this device with no connection needed.'));
    card.appendChild(el('p', undefined, 'If you opened this template by mistake, ask your teacher for the named practice file.'));
    app.appendChild(card);
    return;
  }
  let pack: StudentPack;
  try {
    pack = JSON.parse(packEl.textContent ?? '') as StudentPack;
  } catch {
    app.textContent = '';
    app.appendChild(el('div', 'card', 'This practice file looks damaged. Ask your teacher for a fresh copy.'));
    return;
  }
  let state: PupilState = initialPupilState(pack);
  let hashOk: boolean | null = null;
  let resultJson: string | null = null;
  let resultName = 'rejoin-result.json';
  void verifyPackHash(pack).then((ok) => { hashOk = ok; render(); }).catch(() => { hashOk = false; render(); });

  const dispatch = (a: Parameters<typeof pupilReduce>[2]): void => { state = pupilReduce(pack, state, a); render(); };

  function render(): void {
    app!.textContent = '';
    const activities = pack.activities;
    const current = activities[state.idx];
    const tried = activities.filter((a) => state.progress[a.id]?.visited).length;
    app!.appendChild(el('h1', undefined, pack.title));
    const status = pack.planStatus === 'COMPLETE' ? 'Complete catch-up' : pack.planStatus === 'PARTIAL' ? 'Partial — some items need your teacher' : 'Support note';
    app!.appendChild(el('p', 'hint', `Practice pack · about ${pack.estimatedMinutes} minutes · ${status} · Practice only, not a grade`));
    if (hashOk === false) app!.appendChild(el('div', 'issue', 'This pack file looks damaged or altered (hash mismatch). Practise may still work, but your teacher may not be able to match the result file.'));
    if (pack.humanActions?.length) {
      const hc = el('div', 'card');
      hc.appendChild(el('h2', undefined, 'Please talk to your teacher'));
      const ul = el('ul');
      pack.humanActions.forEach((t) => ul.appendChild(el('li', undefined, t)));
      hc.appendChild(ul);
      app!.appendChild(hc);
    }
    if (!current) {
      app!.appendChild(el('div', 'card', 'There is nothing to practise in this file right now. That is deliberate — your teacher will help you in person.'));
    } else {
      const card = el('article', 'card');
      card.appendChild(el('p', 'hint', `Activity ${state.idx + 1} of ${activities.length} · ${current.required ? 'Required' : 'Extra practice'} · about ${current.estimatedMinutes} min`));
      card.appendChild(el('h2', undefined, current.title));
      (current.texts ?? []).forEach((t) => {
        const p = el('p', undefined, t.text); p.style.whiteSpace = 'pre-wrap'; card.appendChild(p);
        card.appendChild(el('p', 'hint', `Source: ${t.sourceLabel}`));
      });
      if (current.promptText) { const p = el('p', undefined, current.promptText); p.style.whiteSpace = 'pre-wrap'; card.appendChild(p); }
      if (current.requiresTeacher) card.appendChild(el('div', 'issue', 'This step needs your teacher. Ask when you are back in class.'));
      const c = current.check;
      if (c) {
        const prompt = el('p'); const strong = el('strong', undefined, c.prompt); prompt.appendChild(strong); card.appendChild(prompt);
        if (c.type === 'SINGLE_CHOICE') {
          (c.options ?? []).forEach((o) => {
            const lab = el('label', undefined, o.label);
            const inp = document.createElement('input');
            inp.type = 'radio'; inp.name = `choice-${current.id}`; inp.checked = state.answers[current.id] === o.id;
            inp.addEventListener('change', () => dispatch({ type: 'answer', id: current.id, value: o.id }));
            lab.insertBefore(inp, lab.firstChild);
            card.appendChild(lab);
          });
        }
        if (c.type === 'ORDER_SEQUENCE') {
          const ids = state.order[current.id] ?? c.items?.map((i) => i.id) ?? [];
          const ol = el('ol');
          ids.forEach((id) => ol.appendChild(el('li', undefined, c.items?.find((i) => i.id === id)?.label ?? id)));
          card.appendChild(ol);
          ids.forEach((id, pos) => {
            const label = c.items?.find((i) => i.id === id)?.label ?? id;
            const up = el('button', 'secondary', `Move ${label} up`) as HTMLButtonElement;
            up.disabled = pos === 0;
            up.addEventListener('click', () => { const arr = [...ids]; [arr[pos - 1], arr[pos]] = [arr[pos]!, arr[pos - 1]!]; dispatch({ type: 'order', id: current.id, ids: arr }); });
            const down = el('button', 'secondary', `Move ${label} down`) as HTMLButtonElement;
            down.disabled = pos === ids.length - 1;
            down.addEventListener('click', () => { const arr = [...ids]; [arr[pos + 1], arr[pos]] = [arr[pos]!, arr[pos + 1]!]; dispatch({ type: 'order', id: current.id, ids: arr }); });
            card.appendChild(up); card.appendChild(document.createTextNode(' ')); card.appendChild(down); card.appendChild(document.createTextNode(' '));
          });
        }
        if (c.type === 'EXACT_NUMERIC') {
          const lab = el('label', undefined, 'Your answer (integer, decimal with a dot, or fraction)');
          const inp = document.createElement('input');
          inp.type = 'text'; inp.id = `num-${current.id}`; inp.value = state.answers[current.id] ?? '';
          inp.addEventListener('input', () => { state = pupilReduce(pack, state, { type: 'answer', id: current.id, value: inp.value }); });
          card.appendChild(lab); card.appendChild(inp);
        }
        if (c.type === 'HUMAN_CHECK') {
          const bt = el('button', 'secondary', 'I tried this') as HTMLButtonElement;
          bt.addEventListener('click', () => dispatch({ type: 'human', state: 'tried' }));
          const bh = el('button', 'secondary', 'I need some help') as HTMLButtonElement;
          bh.addEventListener('click', () => dispatch({ type: 'human', state: 'needs_help' }));
          card.appendChild(bt); card.appendChild(document.createTextNode(' ')); card.appendChild(bh);
          card.appendChild(el('p', 'hint', 'Your teacher will talk through this with you. Nothing is scored here.'));
        } else {
          const bs = el('button', undefined, 'Check my answer') as HTMLButtonElement;
          bs.addEventListener('click', () => dispatch({ type: 'submit' }));
          card.appendChild(bs); card.appendChild(document.createTextNode(' '));
          if (c.hint) {
            const bh2 = el('button', 'secondary', 'Show hint') as HTMLButtonElement;
            bh2.addEventListener('click', () => dispatch({ type: 'hint' }));
            card.appendChild(bh2); card.appendChild(document.createTextNode(' '));
          }
          if (c.allowReveal) {
            const br = el('button', 'secondary', 'Show practice answer') as HTMLButtonElement;
            br.addEventListener('click', () => dispatch({ type: 'reveal' }));
            card.appendChild(br);
          }
        }
        const fb = state.feedback[current.id];
        if (fb) card.appendChild(el('div', fb.startsWith('Matched') ? 'success-box' : 'issue', fb));
      } else {
        const bm = el('button', undefined, 'Mark as tried') as HTMLButtonElement;
        bm.addEventListener('click', () => dispatch({ type: 'markTried' }));
        const bh = el('button', 'secondary', 'I need some help') as HTMLButtonElement;
        bh.addEventListener('click', () => dispatch({ type: 'needHelp' }));
        card.appendChild(bm); card.appendChild(document.createTextNode(' ')); card.appendChild(bh);
      }
      const nav = el('p');
      const bp = el('button', 'secondary', 'Previous') as HTMLButtonElement;
      bp.disabled = state.idx === 0; bp.addEventListener('click', () => dispatch({ type: 'goto', idx: state.idx - 1 }));
      const bn = el('button', 'secondary', 'Next') as HTMLButtonElement;
      bn.disabled = state.idx >= activities.length - 1; bn.addEventListener('click', () => dispatch({ type: 'goto', idx: state.idx + 1 }));
      const bk = el('button', 'secondary', 'Skip for now') as HTMLButtonElement;
      bk.addEventListener('click', () => dispatch({ type: 'skip' }));
      nav.appendChild(bp); nav.appendChild(document.createTextNode(' ')); nav.appendChild(bn); nav.appendChild(document.createTextNode(' ')); nav.appendChild(bk);
      card.appendChild(nav);
      const reqTried = activities.filter((a) => a.required && state.progress[a.id]?.visited).length;
      const reqTotal = activities.filter((a) => a.required).length;
      card.appendChild(el('p', 'hint', `${tried} of ${activities.length} activities tried (${reqTried} of ${reqTotal} required). Estimates are guides, not countdowns.`));
      app!.appendChild(card);
    }
    if (activities.length > 0) {
      const fin = el('div', 'card');
      fin.appendChild(el('h2', undefined, 'Return your work'));
      fin.appendChild(el('p', undefined, 'When you are finished (or pausing), download the small result file and give it to your teacher. It records only which activities you tried, not grades.'));
      const bf = el('button', undefined, resultJson ? 'Prepare result file again' : 'Prepare result file') as HTMLButtonElement;
      bf.addEventListener('click', () => {
        void buildResult(pack, progressEntries(pack, state), APP_VERSION).then((result) => {
          resultJson = JSON.stringify(result, null, 2);
          resultName = `rejoin-result-${result.resultId}.json`;
          render();
        });
      });
      fin.appendChild(bf);
      if (resultJson) {
        const bd = el('button', undefined, 'Download result file') as HTMLButtonElement;
        bd.addEventListener('click', () => downloadText(resultName, resultJson!));
        fin.appendChild(document.createTextNode(' ')); fin.appendChild(bd);
        const details = el('details');
        details.appendChild(el('summary', undefined, 'See result contents'));
        details.appendChild(el('pre', undefined, resultJson));
        fin.appendChild(details);
      }
      const bp2 = el('button', 'secondary', 'Print this pack') as HTMLButtonElement;
      bp2.addEventListener('click', () => window.print());
      fin.appendChild(document.createTextNode(' ')); fin.appendChild(bp2);
      app!.appendChild(fin);
    }
  }
  render();
}

boot();
