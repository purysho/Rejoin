import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from '../../src/storage/memory.js';
import { createBackup, parseBackup } from '../../src/storage/backup.js';
import { canonicalStringify, strictParseJson } from '../../src/core/model/canonical.js';
import { parseXmlStrict } from '../../src/core/extract/xml.js';
import type { ProjectSnapshot } from '../../src/storage/adapter.js';

function snapshot(revision: number, title = 'Demo'): ProjectSnapshot {
  return {
    project: { id: 'p1', title, revision },
    sources: [], sourceUnits: [], excerpts: [], teacherTexts: [],
    lessons: [], objectives: [], edges: [], recipes: [], checks: [],
  };
}

describe('S01–S06 storage contracts (memory adapter)', () => {
  it('S05 conflicting revision rejected, previous preserved', async () => {
    const a = new MemoryAdapter();
    await a.init();
    expect(await a.putProject(snapshot(1), 0)).toBe('ok');
    expect(await a.putProject(snapshot(2, 'Stale writer'), 0)).toBe('conflict');
    const got = await a.getProject('p1');
    expect((got?.project as { title: string }).title).toBe('Demo');
    expect(await a.putProject(snapshot(2, 'Fresh writer'), 1)).toBe('ok');
    expect(((await a.getProject('p1'))?.project as { title: string }).title).toBe('Fresh writer');
  });
  it('S06 memory mode is honestly labelled; committed reopen returns same snapshot', async () => {
    const a = new MemoryAdapter();
    expect(a.mode).toBe('memory');
    await a.putProject(snapshot(1), 0);
    const again = await a.getProject('p1');
    expect(again).toEqual(snapshot(1));
    expect(await a.listProjects()).toHaveLength(1);
    await a.deleteProject('p1');
    expect(await a.getProject('p1')).toBeNull();
  });
  it('S02 malformed/newer backup rejected; S03 valid backup round-trips', async () => {
    const text = await createBackup([snapshot(1)]);
    const ok = await parseBackup(text);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.envelope.projects).toHaveLength(1);
    const tampered = text.replace('"Demo"', '"Forged"');
    expect((await parseBackup(tampered)).ok).toBe(false);
    const newer = text.replace('"schemaVersion":1', '"schemaVersion":99');
    expect((await parseBackup(newer)).ok).toBe(false);
    expect((await parseBackup('not json')).ok).toBe(false);
  });
  it('S04 frozen snapshots are deep copies: later edits do not mutate stored pack data', async () => {
    const a = new MemoryAdapter();
    const snap = snapshot(1);
    await a.putProject(snap, 0);
    await a.putPack('pack1', '{"frozen":true}');
    (snap.project as { title: string }).title = 'Mutated after save';
    const got = await a.getProject('p1');
    expect((got?.project as { title: string }).title).toBe('Demo');
    expect(await a.getPack('pack1')).toBe('{"frozen":true}');
  });
  it('R07 manual observation persisted append-only and survives reopen of adapter data', async () => {
    const a = new MemoryAdapter(); await a.init();
    await a.putProject(snapshot(1), 0);
    await a.putReview!('p1','rev-1',{id:'rev-1',kind:'manual-observation',resultId:'r1',text:'Paper version checked'});
    await a.putReview!('p1','rev-2',{id:'rev-2',kind:'manual-observation',resultId:'r1',text:'Second observation'});
    const reviews = await a.listReviews!('p1');
    expect(reviews).toHaveLength(2);
    expect(reviews.map(r => (r as {text:string}).text)).toContain('Paper version checked');
    expect(await a.listReviews!('other')).toEqual([]);
  });

});

describe('Security: strict JSON / canonical / XML', () => {
  it('duplicate keys rejected', () => {
    expect(() => strictParseJson('{"a":1,"a":2}')).toThrow();
  });
  it('dangerous keys rejected in parse and stringify', () => {
    expect(() => strictParseJson('{"__proto__":{"polluted":true}}')).toThrow();
    expect(() => strictParseJson('{"constructor":1}')).toThrow();
    expect(() => canonicalStringify({ ['__proto__']: 1 })).toThrow();
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
  it('unpaired surrogates and non-finite numbers rejected', () => {
    expect(() => strictParseJson('{"a":"\\ud800"}')).toThrow();
    expect(() => canonicalStringify(Number.NaN)).toThrow();
    expect(() => canonicalStringify({ n: Infinity })).toThrow();
  });
  it('deep nesting bounded', () => {
    const deep = '['.repeat(40) + ']'.repeat(40);
    expect(() => strictParseJson(deep)).toThrow();
  });
  it('XXE / DTD / ENTITY rejected; benign XML parses', () => {
    expect(parseXmlStrict('<?xml version="1.0"?><!DOCTYPE r [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><r>&xxe;</r>').ok).toBe(false);
    expect(parseXmlStrict('<r a="1"><c>text</c></r>').ok).toBe(true);
    expect(parseXmlStrict('<r><unclosed>').ok).toBe(false);
    expect(parseXmlStrict('<r>&unknown;</r>').ok).toBe(false);
  });
  it('canonical form: key order stable, -0 normalized', () => {
    expect(canonicalStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalStringify({ n: -0 })).toBe('{"n":0}');
  });
});
