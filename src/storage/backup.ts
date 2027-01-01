import { canonicalStringify, strictParseJson } from '../core/model/canonical.js';
import { sha256OfCanonical } from '../core/model/hash.js';
import { APP_VERSION, SCHEMA_VERSION } from '../core/model/limits.js';
import { nowIso } from '../core/model/time.js';
import type { ProjectSnapshot } from './adapter.js';

export interface BackupEnvelope {
  schemaVersion: 1;
  appVersion: string;
  exportedAt: string;
  projects: ProjectSnapshot[];
  manifest: { projectIds: string[]; counts: Record<string, number> };
  envelopeHash: string;
}

export async function createBackup(projects: ProjectSnapshot[]): Promise<string> {
  const counts: Record<string, number> = {};
  let total = 0;
  for (const p of projects) {
    for (const k of ['sources', 'sourceUnits', 'excerpts', 'teacherTexts', 'lessons', 'objectives', 'edges', 'recipes', 'checks'] as const) {
      counts[k] = (counts[k] ?? 0) + p[k].length;
      total += p[k].length;
    }
  }
  void total;
  const body: Omit<BackupEnvelope, 'envelopeHash'> = {
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: nowIso(),
    projects,
    manifest: { projectIds: projects.map((p) => (p.project as { id: string }).id), counts },
  };
  const envelopeHash = await sha256OfCanonical(body);
  return canonicalStringify({ ...body, envelopeHash });
}

export async function parseBackup(text: string): Promise<{ ok: true; envelope: BackupEnvelope } | { ok: false; issues: string[] }> {
  let raw: unknown;
  try {
    raw = strictParseJson(text);
  } catch {
    return { ok: false, issues: ['Backup file is not valid strict JSON'] };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, issues: ['Backup must be an object'] };
  const env = raw as BackupEnvelope;
  if (env.schemaVersion !== 1) return { ok: false, issues: [`Unsupported backup schemaVersion: ${String(env.schemaVersion)}`] };
  if (typeof env.appVersion !== 'string' || typeof env.exportedAt !== 'string' || !Array.isArray(env.projects)) {
    return { ok: false, issues: ['Backup envelope incomplete'] };
  }
  if (!/^[0-9a-f]{64}$/.test(env.envelopeHash ?? '')) return { ok: false, issues: ['envelopeHash missing or invalid'] };
  const { envelopeHash, ...rest } = env;
  const expected = await sha256OfCanonical(rest);
  if (expected !== envelopeHash) return { ok: false, issues: ['Backup hash mismatch — file may be damaged or altered'] };
  return { ok: true, envelope: env };
}

/** CSV alias import (§11.4): bounded strict RFC4180, ≤100 rows, alias ≤40 chars, formula guard. */
export function parseAliasCsv(text: string): { ok: true; rows: Array<{ alias: string; missedLessonIds: string[] }> } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { ok: false, issues: ['CSV is empty'] };
  if (lines.length - 1 > 100) return { ok: false, issues: ['CSV exceeds 100 rows'] };
  const parseRow = (line: string): string[] => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (inQuotes) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; } else inQuotes = false;
        } else cur += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === ',') { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells.map((c) => c.trim());
  };
  const header = parseRow(lines[0]!);
  if (new Set(header).size !== header.length) issues.push('Duplicate CSV headers');
  const aliasIdx = header.findIndex((h) => /^(case|alias|label)$/i.test(h));
  const missedIdx = header.findIndex((h) => /^(missed|missed.?lessons?|lessons?)$/i.test(h));
  if (aliasIdx === -1 || missedIdx === -1) issues.push('CSV needs alias and missed-lesson columns');
  for (const h of header) if (/^[=+\-@|]/.test(h)) issues.push(`Formula-looking header rejected: ${h}`);
  if (issues.length) return { ok: false, issues };
  const rows: Array<{ alias: string; missedLessonIds: string[] }> = [];
  for (let r = 1; r < lines.length; r++) {
    const cells = parseRow(lines[r]!);
    const alias = cells[aliasIdx] ?? '';
    if (alias.length === 0 || [...alias].length > 40) { issues.push(`Row ${r}: alias must be 1–40 chars`); continue; }
    if (/^[=+\-@]/.test(alias)) { issues.push(`Row ${r}: formula-looking alias rejected`); continue; }
    const missedRaw = cells[missedIdx] ?? '';
    const missedLessonIds = missedRaw.split(/[;\s]+/).filter((x) => x.length > 0);
    for (const id of missedLessonIds) if (/^[=+\-@]/.test(id)) issues.push(`Row ${r}: formula-looking lesson id rejected`);
    rows.push({ alias, missedLessonIds });
  }
  return issues.length ? { ok: false, issues } : { ok: true, rows };
}
