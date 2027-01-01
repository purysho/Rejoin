import { assertWellFormedString } from './canonical.js';
import { isStableId } from './ids.js';
import { LIMITS, POLICY_VERSION, SCHEMA_VERSION, STEP_MINUTES_MAX, STEP_MINUTES_MIN } from './limits.js';

export type Validation = { ok: true } | { ok: false; issues: string[] };

const fail = (issues: string[]): Validation => ({ ok: false, issues });
const pass: Validation = { ok: true };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkUnknownKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>, issues: string[], ctx: string): void {
  for (const k of Object.keys(obj)) if (!allowed.has(k)) issues.push(`${ctx}: unknown key "${k}"`);
}

function isNonnegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && Number.isSafeInteger(v);
}
function isPosInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && Number.isSafeInteger(v);
}
function isStr(v: unknown): v is string { return typeof v === 'string'; }
function isBool(v: unknown): v is boolean { return typeof v === 'boolean'; }
function isStrArr(v: unknown): v is string[] { return Array.isArray(v) && v.every((x) => typeof x === 'string'); }

function runeLen(s: string): number {
  let n = 0;
  for (const ch of s) { void ch; n++; }
  return n;
}

export function validateRecord(v: unknown, allowed: readonly string[], required: readonly string[], ctx: string): Validation {
  const issues: string[] = [];
  if (!isRecord(v)) return fail([`${ctx}: expected object`]);
  checkUnknownKeys(v, new Set(allowed), issues, ctx);
  for (const r of required) if (!(r in v)) issues.push(`${ctx}: missing "${r}"`);
  return issues.length ? fail(issues) : pass;
}

export function strField(v: unknown, maxRunes: number, ctx: string, issues: string[], opts?: { nonempty?: boolean }): string | undefined {
  if (!isStr(v)) { issues.push(`${ctx}: expected string`); return undefined; }
  try { assertWellFormedString(v, ctx); } catch { issues.push(`${ctx}: unpaired surrogate`); return undefined; }
  if (runeLen(v) > maxRunes) issues.push(`${ctx}: exceeds ${maxRunes} characters`);
  if (opts?.nonempty && v.trim().length === 0) issues.push(`${ctx}: must not be empty`);
  return v;
}

export function intField(v: unknown, min: number, max: number, ctx: string, issues: string[]): number | undefined {
  if (!isNonnegInt(v) || v < min || v > max) { issues.push(`${ctx}: expected integer ${min}..${max}`); return undefined; }
  return v;
}

export function idField(v: unknown, ctx: string, issues: string[]): string | undefined {
  if (!isStr(v) || !isStableId(v)) { issues.push(`${ctx}: invalid id`); return undefined; }
  return v;
}

export function localeField(v: unknown, ctx: string, issues: string[]): 'en-GB' | 'en-US' | undefined {
  if (v === 'en-GB' || v === 'en-US') return v;
  issues.push(`${ctx}: locale must be en-GB or en-US`);
  return undefined;
}

// ---- Domain entities (logical types per §4.2) ----

export type Locale = 'en-GB' | 'en-US';
export type InstructionState = 'DRAFT' | 'TAUGHT' | 'PLANNED';
export type Importance = 'ESSENTIAL' | 'OPTIONAL';
export type StepKind = 'READ_SOURCE' | 'READ_TEACHER' | 'PRACTICE' | 'CHECK' | 'DISCUSS';
export type CheckType = 'SINGLE_CHOICE' | 'ORDER_SEQUENCE' | 'EXACT_NUMERIC' | 'HUMAN_CHECK';
export type SourceKind = 'PASTE' | 'TEXT' | 'PDF' | 'PPTX';
export type ParseStatus = 'SUCCESS' | 'PARTIAL' | 'UNSUPPORTED' | 'REJECTED';
export type UnitKind = 'PAGE' | 'SLIDE' | 'TEXT_BLOCK';
export type ExcerptPurpose = 'EXPLANATION' | 'EXAMPLE' | 'PRACTICE' | 'REFERENCE';
export type PlanMode = 'DIRECT' | 'MAPPED';
export type DispositionStatus = 'ACCEPTED_FOR_THIS_PLAN' | 'NEED_CONFIRMED' | 'DEFER_TO_HUMAN';
export type TraceState = 'DEFINITE_NEED' | 'CONFIRM_NEED' | 'ACCEPTED' | 'DEFER_HUMAN' | 'UNAVAILABLE';

export interface SourceUnit {
  id: string; sourceId: string; sourceVersion: number; order: number;
  label: string; kind: UnitKind; text: string; textSha256: string;
  warnings: string[]; selectable: boolean; hidden?: boolean;
}
export interface Source {
  id: string; projectId: string; version: number; kind: SourceKind;
  displayName: string; rawSha256: string; byteLength: number;
  parserId: string; parserVersion: string; parseStatus: ParseStatus;
  unitIds: string[]; warningCodes: string[]; rawRetained: boolean;
  importedAt: string; revision: number; modifiedAt: string;
}
export interface ApprovedExcerpt {
  id: string; revision: number; projectId: string;
  sourceId: string; sourceVersion: number; sourceRawSha256: string;
  unitId: string; unitTextSha256: string; start: number; end: number;
  excerptText: string; publicSourceLabel: string;
  approved: boolean; reviewedWarningCodes: string[]; approvedAt: string;
  reviewerLabel?: string; purpose: ExcerptPurpose; modifiedAt: string;
}
export interface TeacherText {
  id: string; revision: number; projectId: string; text: string;
  purpose: ExcerptPurpose; relatedExcerptIds: string[];
  attribution: string; approved: boolean; approvedAt: string; modifiedAt: string;
  /** Pupil-safe source label shown in packs (defaults to attribution). */
  approvalLabel?: string | undefined;
}
export interface Lesson {
  id: string; revision: number; projectId: string; title: string;
  ordinal: number; instructionState: InstructionState;
  objectiveIds: string[]; displayDate?: string; modifiedAt: string;
}
export interface Objective {
  id: string; revision: number; projectId: string; lessonId: string;
  title: string; pupilLabel: string; importance: Importance;
  order: number; primaryRecipeId: string | null;
  approvedRevision: number | null; approvedAt: string | null; modifiedAt: string;
}
export interface Edge {
  id: string; revision: number; projectId: string;
  fromObjectiveId: string; toObjectiveId: string; kind: 'REQUIRED';
  reason: string; approvedFromRevision: number | null;
  approvedToRevision: number | null; approvedEdgeRevision: number | null;
  modifiedAt: string;
}
export interface Step {
  id: string; kind: StepKind; title: string; estimatedMinutes: number;
  excerptRefs: string[]; teacherTextRefs: string[]; checkId?: string;
  promptText?: string; requiresTeacher?: boolean; approved: boolean;
}
export interface Recipe {
  id: string; revision: number; projectId: string; objectiveId: string;
  title: string; requiredSteps: Step[]; optionalSteps: Step[];
  reviewedAt: string | null; approvedRevision: number | null;
  sourceRevisionManifest: string[]; modifiedAt: string;
}
export interface CheckOption { id: string; label: string; feedback?: string }
export interface Check {
  id: string; revision: number; projectId: string; objectiveId: string;
  prompt: string; type: CheckType;
  options?: CheckOption[]; correctOptionId?: string;
  items?: { id: string; label: string }[]; expectedOrder?: string[];
  expectedRational?: { n: string; d: string };
  hint?: string; feedback?: string; allowReveal: boolean;
  approvedRevision: number | null; modifiedAt: string;
}
export interface Disposition {
  objectiveId: string; objectiveRevision: number; status: DispositionStatus;
  reason: string; decisionAt: string; basisReviewId?: string;
  scopeTargetFingerprint: string;
}
export interface PlanningRequest {
  id: string; projectId: string; projectRevision: number;
  mode: PlanMode; targetObjectiveIds: string[]; missedLessonIds: string[];
  explicitNeedObjectiveIds: string[]; dispositions: Disposition[];
  targetNoPrereqConfirmedIds: string[]; budgetMinutes: number;
  optionalPractice: boolean; caseLabel?: string; locale: Locale;
  contentHash: string; revision: number; modifiedAt: string;
}
export interface Project {
  id: string; title: string; description: string; locale: Locale;
  createdAt: string; updatedAt: string; revision: number;
  lessonIds: string[]; sourceIds: string[]; objectiveIds: string[];
  edgeIds: string[]; recipeIds: string[]; archived: boolean;
}

// ---- Validators (strict, unknown keys rejected) ----

export function validateProject(v: unknown): Validation {
  const base = validateRecord(v, ['id', 'title', 'description', 'locale', 'createdAt', 'updatedAt', 'revision', 'lessonIds', 'sourceIds', 'objectiveIds', 'edgeIds', 'recipeIds', 'archived'], ['id', 'title', 'description', 'locale', 'createdAt', 'updatedAt', 'revision', 'lessonIds', 'sourceIds', 'objectiveIds', 'edgeIds', 'recipeIds', 'archived'], 'project');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'project.id', issues);
  strField(o.title, LIMITS.maxTitleChars, 'project.title', issues, { nonempty: true });
  strField(o.description, LIMITS.maxTitleDescChars, 'project.description', issues);
  localeField(o.locale, 'project.locale', issues);
  strField(o.createdAt, 40, 'project.createdAt', issues);
  strField(o.updatedAt, 40, 'project.updatedAt', issues);
  if (!isPosInt(o.revision)) issues.push('project.revision: positive integer required');
  for (const f of ['lessonIds', 'sourceIds', 'objectiveIds', 'edgeIds', 'recipeIds']) {
    if (!isStrArr(o[f])) issues.push(`project.${f}: string array required`);
  }
  if (!isBool(o.archived)) issues.push('project.archived: boolean required');
  if (runeLen(String(o.title ?? '')) + runeLen(String(o.description ?? '')) > LIMITS.maxTitleDescChars) issues.push('project: title+description exceeds 1000 chars');
  return issues.length ? fail(issues) : pass;
}

export function validateSourceUnit(v: unknown): Validation {
  const base = validateRecord(v, ['id', 'sourceId', 'sourceVersion', 'order', 'label', 'kind', 'text', 'textSha256', 'warnings', 'selectable', 'hidden'], ['id', 'sourceId', 'sourceVersion', 'order', 'label', 'kind', 'text', 'textSha256', 'warnings', 'selectable'], 'sourceUnit');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'unit.id', issues); idField(o.sourceId, 'unit.sourceId', issues);
  if (!isPosInt(o.sourceVersion)) issues.push('unit.sourceVersion: positive integer');
  if (!isNonnegInt(o.order)) issues.push('unit.order: nonnegative integer');
  strField(o.label, 200, 'unit.label', issues, { nonempty: true });
  if (o.kind !== 'PAGE' && o.kind !== 'SLIDE' && o.kind !== 'TEXT_BLOCK') issues.push('unit.kind: PAGE|SLIDE|TEXT_BLOCK');
  if (!isStr(o.text) || runeLen(o.text) > LIMITS.maxUnitChars) issues.push('unit.text: too long or not string');
  if (isStr(o.text)) strField(o.text, LIMITS.maxUnitChars, 'unit.text', issues);
  if (!isStr(o.textSha256) || !/^[0-9a-f]{64}$/.test(o.textSha256)) issues.push('unit.textSha256: sha256 hex required');
  if (!isStrArr(o.warnings)) issues.push('unit.warnings: string array');
  if (!isBool(o.selectable)) issues.push('unit.selectable: boolean');
  if ('hidden' in o && !isBool(o.hidden)) issues.push('unit.hidden: boolean');
  return issues.length ? fail(issues) : pass;
}

export function validateSource(v: unknown): Validation {
  const base = validateRecord(v, ['id', 'projectId', 'version', 'kind', 'displayName', 'rawSha256', 'byteLength', 'parserId', 'parserVersion', 'parseStatus', 'unitIds', 'warningCodes', 'rawRetained', 'importedAt', 'revision', 'modifiedAt'], ['id', 'projectId', 'version', 'kind', 'displayName', 'rawSha256', 'byteLength', 'parserId', 'parserVersion', 'parseStatus', 'unitIds', 'warningCodes', 'rawRetained', 'importedAt', 'revision', 'modifiedAt'], 'source');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'source.id', issues); idField(o.projectId, 'source.projectId', issues);
  if (!isPosInt(o.version)) issues.push('source.version: positive integer');
  if (!['PASTE', 'TEXT', 'PDF', 'PPTX'].includes(String(o.kind))) issues.push('source.kind invalid');
  strField(o.displayName, 200, 'source.displayName', issues, { nonempty: true });
  if (!isStr(o.rawSha256) || !/^[0-9a-f]{64}$/.test(o.rawSha256)) issues.push('source.rawSha256: sha256 hex required');
  if (!isNonnegInt(o.byteLength)) issues.push('source.byteLength: nonnegative integer');
  strField(o.parserId, 80, 'source.parserId', issues, { nonempty: true });
  strField(o.parserVersion, 80, 'source.parserVersion', issues, { nonempty: true });
  if (!['SUCCESS', 'PARTIAL', 'UNSUPPORTED', 'REJECTED'].includes(String(o.parseStatus))) issues.push('source.parseStatus invalid');
  if (!isStrArr(o.unitIds) || (o.unitIds as string[]).length > LIMITS.maxUnitsPerSource) issues.push('source.unitIds: bounded string array');
  if (!isStrArr(o.warningCodes)) issues.push('source.warningCodes: string array');
  if (!isBool(o.rawRetained)) issues.push('source.rawRetained: boolean');
  strField(o.importedAt, 40, 'source.importedAt', issues);
  if (!isPosInt(o.revision)) issues.push('source.revision: positive integer');
  strField(o.modifiedAt, 40, 'source.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateApprovedExcerpt(v: unknown): Validation {
  const allowed = ['id', 'revision', 'projectId', 'sourceId', 'sourceVersion', 'sourceRawSha256', 'unitId', 'unitTextSha256', 'start', 'end', 'excerptText', 'publicSourceLabel', 'approved', 'reviewedWarningCodes', 'approvedAt', 'reviewerLabel', 'purpose', 'modifiedAt'];
  const base = validateRecord(v, allowed, allowed.filter((k) => k !== 'reviewerLabel'), 'excerpt');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'excerpt.id', issues); idField(o.projectId, 'excerpt.projectId', issues);
  idField(o.sourceId, 'excerpt.sourceId', issues); idField(o.unitId, 'excerpt.unitId', issues);
  if (!isPosInt(o.revision) || !isPosInt(o.sourceVersion)) issues.push('excerpt.revision/sourceVersion: positive integer');
  if (!isStr(o.sourceRawSha256) || !/^[0-9a-f]{64}$/.test(o.sourceRawSha256)) issues.push('excerpt.sourceRawSha256: sha256');
  if (!isStr(o.unitTextSha256) || !/^[0-9a-f]{64}$/.test(o.unitTextSha256)) issues.push('excerpt.unitTextSha256: sha256');
  if (!isNonnegInt(o.start) || !isNonnegInt(o.end) || (o.end as number) < (o.start as number)) issues.push('excerpt.start/end invalid');
  const text = strField(o.excerptText, LIMITS.maxExcerptChars, 'excerpt.excerptText', issues, { nonempty: true });
  if (text !== undefined && isNonnegInt(o.start) && isNonnegInt(o.end) && (o.end as number) - (o.start as number) !== text.length) issues.push('excerpt: span length != text length');
  strField(o.publicSourceLabel, 120, 'excerpt.publicSourceLabel', issues, { nonempty: true });
  if (!isBool(o.approved)) issues.push('excerpt.approved: boolean');
  if (!isStrArr(o.reviewedWarningCodes)) issues.push('excerpt.reviewedWarningCodes: string array');
  strField(o.approvedAt, 40, 'excerpt.approvedAt', issues);
  if ('reviewerLabel' in o && o.reviewerLabel !== undefined) strField(o.reviewerLabel, 120, 'excerpt.reviewerLabel', issues);
  if (!['EXPLANATION', 'EXAMPLE', 'PRACTICE', 'REFERENCE'].includes(String(o.purpose))) issues.push('excerpt.purpose invalid');
  strField(o.modifiedAt, 40, 'excerpt.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateLesson(v: unknown): Validation {
  const allowed = ['id', 'revision', 'projectId', 'title', 'ordinal', 'instructionState', 'objectiveIds', 'displayDate', 'modifiedAt'];
  const base = validateRecord(v, allowed, allowed.filter((k) => k !== 'displayDate'), 'lesson');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'lesson.id', issues); idField(o.projectId, 'lesson.projectId', issues);
  if (!isPosInt(o.revision)) issues.push('lesson.revision');
  strField(o.title, LIMITS.maxTitleChars, 'lesson.title', issues, { nonempty: true });
  if (!isNonnegInt(o.ordinal)) issues.push('lesson.ordinal: nonnegative integer');
  if (!['DRAFT', 'TAUGHT', 'PLANNED'].includes(String(o.instructionState))) issues.push('lesson.instructionState invalid');
  if (!isStrArr(o.objectiveIds)) issues.push('lesson.objectiveIds: string array');
  if ('displayDate' in o && o.displayDate !== undefined && (!isStr(o.displayDate) || !/^\d{4}-\d{2}-\d{2}$/.test(o.displayDate))) issues.push('lesson.displayDate: YYYY-MM-DD');
  strField(o.modifiedAt, 40, 'lesson.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateObjective(v: unknown): Validation {
  const allowed = ['id', 'revision', 'projectId', 'lessonId', 'title', 'pupilLabel', 'importance', 'order', 'primaryRecipeId', 'approvedRevision', 'approvedAt', 'modifiedAt'];
  const base = validateRecord(v, allowed, allowed, 'objective');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'objective.id', issues); idField(o.projectId, 'objective.projectId', issues); idField(o.lessonId, 'objective.lessonId', issues);
  if (!isPosInt(o.revision)) issues.push('objective.revision');
  strField(o.title, 500, 'objective.title', issues, { nonempty: true });
  strField(o.pupilLabel, 120, 'objective.pupilLabel', issues, { nonempty: true });
  if (o.importance !== 'ESSENTIAL' && o.importance !== 'OPTIONAL') issues.push('objective.importance invalid');
  if (!isNonnegInt(o.order)) issues.push('objective.order');
  if (o.primaryRecipeId !== null) idField(o.primaryRecipeId, 'objective.primaryRecipeId', issues);
  if (o.approvedRevision !== null && !isPosInt(o.approvedRevision)) issues.push('objective.approvedRevision');
  if (o.approvedAt !== null && !isStr(o.approvedAt)) issues.push('objective.approvedAt');
  strField(o.modifiedAt, 40, 'objective.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateEdge(v: unknown): Validation {
  const allowed = ['id', 'revision', 'projectId', 'fromObjectiveId', 'toObjectiveId', 'kind', 'reason', 'approvedFromRevision', 'approvedToRevision', 'approvedEdgeRevision', 'modifiedAt'];
  const base = validateRecord(v, allowed, allowed, 'edge');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'edge.id', issues); idField(o.projectId, 'edge.projectId', issues);
  idField(o.fromObjectiveId, 'edge.from', issues); idField(o.toObjectiveId, 'edge.to', issues);
  if (!isPosInt(o.revision)) issues.push('edge.revision');
  if (o.kind !== 'REQUIRED') issues.push('edge.kind must be REQUIRED');
  strField(o.reason, 1000, 'edge.reason', issues, { nonempty: true });
  for (const f of ['approvedFromRevision', 'approvedToRevision', 'approvedEdgeRevision']) {
    if (o[f] !== null && !isPosInt(o[f])) issues.push(`edge.${f}`);
  }
  strField(o.modifiedAt, 40, 'edge.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateStep(v: unknown, ctx = 'step'): Validation {
  const allowed = ['id', 'kind', 'title', 'estimatedMinutes', 'excerptRefs', 'teacherTextRefs', 'checkId', 'promptText', 'requiresTeacher', 'approved'];
  const base = validateRecord(v, allowed, ['id', 'kind', 'title', 'estimatedMinutes', 'excerptRefs', 'teacherTextRefs', 'approved'], ctx);
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, `${ctx}.id`, issues);
  const kinds: StepKind[] = ['READ_SOURCE', 'READ_TEACHER', 'PRACTICE', 'CHECK', 'DISCUSS'];
  if (!kinds.includes(o.kind as StepKind)) issues.push(`${ctx}.kind invalid`);
  strField(o.title, 120, `${ctx}.title`, issues, { nonempty: true });
  intField(o.estimatedMinutes, STEP_MINUTES_MIN, STEP_MINUTES_MAX, `${ctx}.estimatedMinutes`, issues);
  if (!isStrArr(o.excerptRefs) || !isStrArr(o.teacherTextRefs)) issues.push(`${ctx}: refs must be string arrays`);
  if (o.kind === 'READ_SOURCE' && isStrArr(o.excerptRefs) && o.excerptRefs.length === 0) issues.push(`${ctx}: READ_SOURCE requires excerpt refs`);
  if (o.kind === 'READ_TEACHER' && isStrArr(o.teacherTextRefs) && o.teacherTextRefs.length === 0) issues.push(`${ctx}: READ_TEACHER requires teacher text refs`);
  if (o.kind === 'CHECK' && !('checkId' in o)) issues.push(`${ctx}: CHECK requires checkId`);
  if (o.kind === 'DISCUSS' && o.requiresTeacher !== true) issues.push(`${ctx}: DISCUSS requires requiresTeacher=true`);
  if ('promptText' in o && o.promptText !== undefined) strField(o.promptText, LIMITS.maxExcerptChars, `${ctx}.promptText`, issues);
  if (!isBool(o.approved)) issues.push(`${ctx}.approved: boolean`);
  return issues.length ? fail(issues) : pass;
}

export function validateRecipe(v: unknown): Validation {
  const allowed = ['id', 'revision', 'projectId', 'objectiveId', 'title', 'requiredSteps', 'optionalSteps', 'reviewedAt', 'approvedRevision', 'sourceRevisionManifest', 'modifiedAt'];
  const base = validateRecord(v, allowed, allowed, 'recipe');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'recipe.id', issues); idField(o.projectId, 'recipe.projectId', issues); idField(o.objectiveId, 'recipe.objectiveId', issues);
  if (!isPosInt(o.revision)) issues.push('recipe.revision');
  strField(o.title, 200, 'recipe.title', issues, { nonempty: true });
  if (!Array.isArray(o.requiredSteps) || o.requiredSteps.length > LIMITS.maxRequiredStepsPerRecipe) issues.push('recipe.requiredSteps: bounded array');
  else o.requiredSteps.forEach((s, idx) => { const r = validateStep(s, `recipe.requiredSteps[${idx}]`); if (!r.ok) issues.push(...r.issues); });
  if (!Array.isArray(o.optionalSteps) || o.optionalSteps.length > LIMITS.maxOptionalStepsPerObjective) issues.push('recipe.optionalSteps: bounded array');
  else o.optionalSteps.forEach((s, idx) => { const r = validateStep(s, `recipe.optionalSteps[${idx}]`); if (!r.ok) issues.push(...r.issues); });
  if (o.reviewedAt !== null && !isStr(o.reviewedAt)) issues.push('recipe.reviewedAt');
  if (o.approvedRevision !== null && !isPosInt(o.approvedRevision)) issues.push('recipe.approvedRevision');
  if (!isStrArr(o.sourceRevisionManifest)) issues.push('recipe.sourceRevisionManifest: string array');
  strField(o.modifiedAt, 40, 'recipe.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateCheck(v: unknown): Validation {
  const allowed = ['id', 'revision', 'projectId', 'objectiveId', 'prompt', 'type', 'options', 'correctOptionId', 'items', 'expectedOrder', 'expectedRational', 'hint', 'feedback', 'allowReveal', 'approvedRevision', 'modifiedAt'];
  const base = validateRecord(v, allowed, ['id', 'revision', 'projectId', 'objectiveId', 'prompt', 'type', 'allowReveal', 'approvedRevision', 'modifiedAt'], 'check');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'check.id', issues); idField(o.projectId, 'check.projectId', issues); idField(o.objectiveId, 'check.objectiveId', issues);
  if (!isPosInt(o.revision)) issues.push('check.revision');
  strField(o.prompt, 2000, 'check.prompt', issues, { nonempty: true });
  const types: CheckType[] = ['SINGLE_CHOICE', 'ORDER_SEQUENCE', 'EXACT_NUMERIC', 'HUMAN_CHECK'];
  if (!types.includes(o.type as CheckType)) issues.push('check.type invalid');
  if (!isBool(o.allowReveal)) issues.push('check.allowReveal: boolean');
  if (o.approvedRevision !== null && !isPosInt(o.approvedRevision)) issues.push('check.approvedRevision');
  strField(o.modifiedAt, 40, 'check.modifiedAt', issues);
  if (o.type === 'SINGLE_CHOICE') {
    if (!Array.isArray(o.options) || o.options.length < 2 || o.options.length > 6) issues.push('check.options: 2..6 required');
    else {
      const labels = new Set<string>();
      for (const opt of o.options as unknown[]) {
        if (!isRecord(opt)) { issues.push('check.options[]: object'); continue; }
        checkUnknownKeys(opt, new Set(['id', 'label', 'feedback']), issues, 'check.options[]');
        idField(opt.id, 'option.id', issues);
        const label = strField(opt.label, 500, 'option.label', issues, { nonempty: true });
        if (label !== undefined) {
          const t = label.trim();
          if (labels.has(t)) issues.push('check.options: duplicate labels');
          labels.add(t);
        }
      }
    }
    if (!isStr(o.correctOptionId)) issues.push('check.correctOptionId required');
    else if (Array.isArray(o.options) && !(o.options as Record<string, unknown>[]).some((x) => x && typeof x === 'object' && (x as Record<string, unknown>).id === o.correctOptionId)) issues.push('check.correctOptionId: not an option');
  }
  if (o.type === 'ORDER_SEQUENCE') {
    if (!Array.isArray(o.items) || o.items.length < 2 || o.items.length > 8) issues.push('check.items: 2..8 required');
    if (!isStrArr(o.expectedOrder)) issues.push('check.expectedOrder: string array');
    else if (Array.isArray(o.items)) {
      const ids = (o.items as Record<string, unknown>[]).map((x) => String(x?.id ?? ''));
      if (new Set(ids).size !== ids.length) issues.push('check.items: duplicate ids');
      if (new Set(o.expectedOrder).size !== o.expectedOrder.length || o.expectedOrder.length !== ids.length || !o.expectedOrder.every((x) => ids.includes(x))) issues.push('check.expectedOrder: must be a permutation of items');
    }
  }
  if (o.type === 'EXACT_NUMERIC') {
    const er = o.expectedRational as Record<string, unknown> | undefined;
    if (!isRecord(er)) issues.push('check.expectedRational required');
    else {
      checkUnknownKeys(er, new Set(['n', 'd']), issues, 'expectedRational');
      if (!isStr(er.n) || !/^-?[0-9]{1,13}$/.test(er.n)) issues.push('expectedRational.n invalid');
      if (!isStr(er.d) || !/^[0-9]{1,13}$/.test(er.d) || BigInt(er.d) === 0n) issues.push('expectedRational.d invalid');
    }
  }
  if ('hint' in o && o.hint !== undefined) strField(o.hint, 1000, 'check.hint', issues);
  if ('feedback' in o && o.feedback !== undefined) strField(o.feedback, 2000, 'check.feedback', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateDisposition(v: unknown): Validation {
  const allowed = ['objectiveId', 'objectiveRevision', 'status', 'reason', 'decisionAt', 'basisReviewId', 'scopeTargetFingerprint'];
  const base = validateRecord(v, allowed, allowed.filter((k) => k !== 'basisReviewId'), 'disposition');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.objectiveId, 'disposition.objectiveId', issues);
  if (!isPosInt(o.objectiveRevision)) issues.push('disposition.objectiveRevision');
  if (!['ACCEPTED_FOR_THIS_PLAN', 'NEED_CONFIRMED', 'DEFER_TO_HUMAN'].includes(String(o.status))) issues.push('disposition.status invalid');
  strField(o.reason, 400, 'disposition.reason', issues, { nonempty: true });
  strField(o.decisionAt, 40, 'disposition.decisionAt', issues);
  strField(o.scopeTargetFingerprint, 80, 'disposition.scopeTargetFingerprint', issues, { nonempty: true });
  return issues.length ? fail(issues) : pass;
}

export function validatePlanningRequest(v: unknown): Validation {
  const allowed = ['id', 'projectId', 'projectRevision', 'mode', 'targetObjectiveIds', 'missedLessonIds', 'explicitNeedObjectiveIds', 'dispositions', 'targetNoPrereqConfirmedIds', 'budgetMinutes', 'optionalPractice', 'caseLabel', 'locale', 'contentHash', 'revision', 'modifiedAt'];
  const base = validateRecord(v, allowed, allowed.filter((k) => k !== 'caseLabel'), 'request');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'request.id', issues); idField(o.projectId, 'request.projectId', issues);
  if (!isPosInt(o.projectRevision)) issues.push('request.projectRevision');
  if (o.mode !== 'DIRECT' && o.mode !== 'MAPPED') issues.push('request.mode invalid');
  if (!isStrArr(o.targetObjectiveIds) || o.targetObjectiveIds.length > LIMITS.maxTargetsPerRequest) issues.push('request.targetObjectiveIds: bounded');
  if (!isStrArr(o.missedLessonIds)) issues.push('request.missedLessonIds');
  if (!isStrArr(o.explicitNeedObjectiveIds)) issues.push('request.explicitNeedObjectiveIds');
  if (!Array.isArray(o.dispositions)) issues.push('request.dispositions');
  else o.dispositions.forEach((d, idx) => { const r = validateDisposition(d); if (!r.ok) issues.push(...r.issues.map((x) => `dispositions[${idx}] ${x}`)); });
  if (!isStrArr(o.targetNoPrereqConfirmedIds)) issues.push('request.targetNoPrereqConfirmedIds');
  intField(o.budgetMinutes, LIMITS.minBudgetMinutes, LIMITS.maxBudgetMinutes, 'request.budgetMinutes', issues);
  if (!isBool(o.optionalPractice)) issues.push('request.optionalPractice: boolean');
  if ('caseLabel' in o && o.caseLabel !== undefined) strField(o.caseLabel, 40, 'request.caseLabel', issues);
  localeField(o.locale, 'request.locale', issues);
  if (!isStr(o.contentHash) || !/^[0-9a-f]{64}$/.test(o.contentHash)) issues.push('request.contentHash: sha256');
  if (!isPosInt(o.revision)) issues.push('request.revision');
  strField(o.modifiedAt, 40, 'request.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export function validateTeacherText(v: unknown): Validation {
  const allowed = ['id', 'revision', 'projectId', 'text', 'purpose', 'relatedExcerptIds', 'attribution', 'approved', 'approvedAt', 'modifiedAt', 'approvalLabel'];
  const base = validateRecord(v, allowed, allowed.filter((k) => k !== 'approvalLabel'), 'teacherText');
  if (!base.ok) return base;
  const o = v as Record<string, unknown>; const issues: string[] = [];
  idField(o.id, 'teacherText.id', issues); idField(o.projectId, 'teacherText.projectId', issues);
  if (!isPosInt(o.revision)) issues.push('teacherText.revision');
  strField(o.text, LIMITS.maxExcerptChars, 'teacherText.text', issues, { nonempty: true });
  if (!['EXPLANATION', 'EXAMPLE', 'PRACTICE', 'REFERENCE'].includes(String(o.purpose))) issues.push('teacherText.purpose invalid');
  if (!isStrArr(o.relatedExcerptIds)) issues.push('teacherText.relatedExcerptIds');
  strField(o.attribution, 200, 'teacherText.attribution', issues, { nonempty: true });
  if (!isBool(o.approved)) issues.push('teacherText.approved: boolean');
  strField(o.approvedAt, 40, 'teacherText.approvedAt', issues);
  strField(o.modifiedAt, 40, 'teacherText.modifiedAt', issues);
  return issues.length ? fail(issues) : pass;
}

export const ENVELOPE_CONSTANTS = { SCHEMA_VERSION, POLICY_VERSION } as const;
