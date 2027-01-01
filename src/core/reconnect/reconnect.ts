import { canonicalStringify, strictParseJson } from '../model/canonical.js';
import { sha256OfCanonical } from '../model/hash.js';
import { newId } from '../model/ids.js';
import { LIMITS, SCHEMA_VERSION } from '../model/limits.js';
import { sortIds } from '../model/ids.js';
import type { StudentPack } from '../recover/pack.js';
import { validateCheckProgressInvariants, type ActivityProgress, type CheckProgress, type HumanState } from '../verify/reducer.js';

export interface StudentResult {
  schemaVersion: 1;
  appVersion: string;
  packId: string;
  packHash: string;
  resultId: string;
  token?: string;
  progress: ResultProgressEntry[];
  resultHash: string;
}

export interface ResultProgressEntry {
  activityId: string;
  visited: boolean;
  skipped: boolean;
  help: boolean;
  check?: CheckProgress;
}

export type ImportOutcome =
  | { status: 'IMPORTED'; result: StudentResult }
  | { status: 'DUPLICATE'; resultId: string }
  | { status: 'SAME_OBSERVATIONS'; resultId: string }
  | { status: 'CONFLICT'; resultId: string }
  | { status: 'UNKNOWN_PACK' }
  | { status: 'QUARANTINED'; issues: string[] };

const RESULT_KEYS = new Set(['schemaVersion', 'appVersion', 'packId', 'packHash', 'resultId', 'resultHash', 'token', 'progress']);
const ENTRY_KEYS = new Set(['activityId', 'visited', 'skipped', 'help', 'check']);
const CHECK_KEYS = new Set(['checkId', 'validAttempts', 'firstIndependent', 'firstOutcome', 'hintBeforeFirst', 'revealBeforeFirst', 'anyHint', 'anyReveal', 'lastOutcome', 'laterMatched', 'humanState']);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateResultShape(raw: unknown): string[] {
  const issues: string[] = [];
  if (!isRecord(raw)) return ['result must be an object'];
  for (const k of Object.keys(raw)) if (!RESULT_KEYS.has(k)) issues.push(`unknown key ${k}`);
  for (const k of ['schemaVersion', 'appVersion', 'packId', 'packHash', 'resultId', 'resultHash', 'progress']) {
    if (!(k in raw)) issues.push(`missing ${k}`);
  }
  if (raw.schemaVersion !== 1) issues.push('schemaVersion must be 1');
  if (typeof raw.appVersion !== 'string' || raw.appVersion.length === 0 || raw.appVersion.length > 40) issues.push('appVersion invalid');
  if (typeof raw.packId !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(raw.packId)) issues.push('packId invalid');
  if (typeof raw.packHash !== 'string' || !/^[0-9a-f]{64}$/.test(raw.packHash)) issues.push('packHash invalid');
  if (typeof raw.resultId !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(raw.resultId)) issues.push('resultId invalid');
  if (typeof raw.resultHash !== 'string' || !/^[0-9a-f]{64}$/.test(raw.resultHash)) issues.push('resultHash invalid');
  if ('token' in raw && raw.token !== undefined && (typeof raw.token !== 'string' || raw.token.length > 64 || !/^[A-Za-z0-9_-]+$/.test(raw.token))) issues.push('token invalid');
  if (!Array.isArray(raw.progress)) { issues.push('progress must be array'); return issues; }
  if (raw.progress.length > 500) issues.push('progress too large');
  const seen = new Set<string>();
  for (const entry of raw.progress as unknown[]) {
    if (!isRecord(entry)) { issues.push('progress entry must be object'); continue; }
    for (const k of Object.keys(entry)) if (!ENTRY_KEYS.has(k)) issues.push(`entry unknown key ${k}`);
    const aid = entry.activityId;
    if (typeof aid !== 'string' || !/^a[0-9]{3,}$/.test(aid)) issues.push('activityId invalid');
    else if (seen.has(aid)) issues.push(`duplicate activity ${aid}`);
    else seen.add(aid);
    if (typeof entry.visited !== 'boolean' || typeof entry.skipped !== 'boolean' || typeof entry.help !== 'boolean') issues.push('entry flags must be boolean');
    if (entry.visited === true && entry.skipped === true) issues.push('visited and skipped are mutually exclusive');
    if ('check' in entry && entry.check !== undefined) {
      const c = entry.check;
      if (!isRecord(c)) { issues.push('check must be object'); continue; }
      for (const k of Object.keys(c)) if (!CHECK_KEYS.has(k)) issues.push(`check unknown key ${k}`);
      for (const k of CHECK_KEYS) if (!(k in c)) issues.push(`check missing ${k}`);
      if (typeof c.checkId !== 'string' || !/^c[0-9]{3,}$/.test(c.checkId)) issues.push('checkId invalid');
      if (typeof c.validAttempts !== 'number' || !Number.isInteger(c.validAttempts) || c.validAttempts < 0 || c.validAttempts > 20) issues.push('validAttempts out of range');
      for (const f of ['firstIndependent', 'firstOutcome', 'lastOutcome'] as const) {
        if (!['matched', 'not_matched', 'none'].includes(String(c[f]))) issues.push(`${f} invalid`);
      }
      for (const f of ['hintBeforeFirst', 'revealBeforeFirst', 'anyHint', 'anyReveal', 'laterMatched'] as const) {
        if (typeof c[f] !== 'boolean') issues.push(`${f} must be boolean`);
      }
      if (!['not_checked', 'tried', 'needs_help'].includes(String(c.humanState))) issues.push('humanState invalid');
      if (isRecord(c)) {
        const inv = validateCheckProgressInvariants(c as unknown as CheckProgress);
        issues.push(...inv);
      }
    }
  }
  return issues;
}

export async function computeResultHash(result: Omit<StudentResult, 'resultHash'>): Promise<string> {
  return sha256OfCanonical(result);
}

export async function parseAndVerifyResult(text: string): Promise<{ ok: true; result: StudentResult } | { ok: false; issues: string[] }> {
  if (new TextEncoder().encode(text).length > LIMITS.maxResultBytes) return { ok: false, issues: ['Result file exceeds 256 KiB'] };
  let raw: unknown;
  try {
    raw = strictParseJson(text);
  } catch {
    return { ok: false, issues: ['Result file is not valid strict JSON'] };
  }
  const shapeIssues = validateResultShape(raw);
  if (shapeIssues.length) return { ok: false, issues: shapeIssues };
  const result = raw as StudentResult;
  const { resultHash, ...rest } = result;
  const expected = await sha256OfCanonical(rest);
  if (expected !== resultHash) return { ok: false, issues: ['resultHash mismatch'] };
  return { ok: true, result };
}

/** Normalized observation signature (§8.3): expand missing entries to defaults from the frozen pack. */
export function observationSignature(result: StudentResult, pack: StudentPack): string {
  const byId = new Map(result.progress.map((p) => [p.activityId, p]));
  const normalized = pack.activities.map((a) => {
    const p = byId.get(a.id);
    const base: ResultProgressEntry = p ?? { activityId: a.id, visited: false, skipped: false, help: false };
    return canonicalStringify(base);
  });
  return normalized.join('\n');
}

export interface StoredResultRecord {
  result: StudentResult;
  importedAt: string;
  sourceBasename: string;
  reviewStatus: 'IMPORTED' | 'REVIEWED';
  duplicateOfResultId?: string;
}

export function classifyImport(
  incoming: StudentResult,
  pack: StudentPack | null,
  existing: StudentResult[],
): ImportOutcome {
  if (!pack) return { status: 'UNKNOWN_PACK' };
  if (incoming.packId !== pack.packId || incoming.packHash !== pack.packHash) return { status: 'QUARANTINED', issues: ['pack mismatch'] };
  if ((incoming.token ?? null) !== (pack.token ?? null)) return { status: 'QUARANTINED', issues: ['token mismatch'] };
  // Activity/check existence.
  for (const entry of incoming.progress) {
    const act = pack.activities.find((a) => a.id === entry.activityId);
    if (!act) return { status: 'QUARANTINED', issues: [`unknown activity ${entry.activityId}`] };
    if (entry.check) {
      if (!act.check) return { status: 'QUARANTINED', issues: [`activity ${entry.activityId} has no check`] };
      if (entry.check.checkId !== act.check.id) return { status: 'QUARANTINED', issues: [`check id mismatch ${entry.activityId}`] };
      const inv = validateCheckProgressInvariants(entry.check, act.check.type);
      if (inv.length) return { status: 'QUARANTINED', issues: inv };
    }
  }
  const sig = observationSignature(incoming, pack);
  for (const prev of existing) {
    if (prev.resultId === incoming.resultId) {
      return prev.resultHash === incoming.resultHash
        ? { status: 'DUPLICATE', resultId: prev.resultId }
        : { status: 'CONFLICT', resultId: prev.resultId };
    }
    if (observationSignature(prev, pack) === sig) return { status: 'SAME_OBSERVATIONS', resultId: prev.resultId };
  }
  return { status: 'IMPORTED', result: incoming };
}

export async function buildResult(
  pack: StudentPack,
  progress: ActivityProgress[],
  appVersion: string,
  resultIdOverride?: string,
): Promise<StudentResult> {
  const entries: ResultProgressEntry[] = progress.map((p) => ({
    activityId: p.activityId,
    visited: p.visited,
    skipped: p.skipped,
    help: p.help,
    ...(p.check ? { check: p.check } : {}),
  }));
  entries.sort((a, b) => (a.activityId < b.activityId ? -1 : 1));
  const body: Omit<StudentResult, 'resultHash'> = {
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    packId: pack.packId,
    packHash: pack.packHash,
    resultId: resultIdOverride ?? `result_${newId().slice(0, 12)}`,
    ...(pack.token ? { token: pack.token } : {}),
    progress: entries,
  };
  const resultHash = await computeResultHash(body);
  return { ...body, resultHash };
}

export { sortIds };
export type { HumanState };
