import { sha256Hex } from '../model/hash.js';
import { LIMITS } from '../model/limits.js';
import { parsePdf } from './pdf.js';
import { parsePptx } from './pptx.js';
import { decodeUtf8Strict, hasPdfSignature, hasZipSignature, isEncryptedPdf, parsePlainText, preflightSize, sanitizeBasename, type ExtractUnitDraft } from './text.js';

export interface ExtractInputFile {
  name: string;
  bytes: Uint8Array;
}

export interface ExtractOutcome {
  ok: boolean;
  errorCode?: string | undefined;
  kind: 'PASTE' | 'TEXT' | 'PDF' | 'PPTX';
  units: ExtractUnitDraft[];
  warningCodes: string[];
  rawSha256: string;
  displayName: string;
  parserId: string;
  parserVersion: string;
}

type Hint = 'TEXT' | 'PDF' | 'PPTX';

function kindFromName(name: string): Hint {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'PDF';
  if (lower.endsWith('.pptx') || lower.endsWith('.pptm')) return 'PPTX';
  return 'TEXT';
}

export async function extractFromBytes(file: ExtractInputFile, signal?: { cancelled: boolean }): Promise<ExtractOutcome> {
  const displayName = sanitizeBasename(file.name);
  const rawSha256 = await sha256Hex(file.bytes);
  const hint = kindFromName(file.name);
  const base = { rawSha256, displayName };

  const sizeCheck = preflightSize(file.bytes.length, hint);
  if (!sizeCheck.ok) {
    return { ok: false, errorCode: 'INPUT_TOO_LARGE', kind: hint === 'TEXT' ? 'TEXT' : hint, units: [], warningCodes: ['INPUT_TOO_LARGE'], parserId: 'preflight', parserVersion: '1', ...base };
  }

  if (hint === 'PDF') {
    if (!hasPdfSignature(file.bytes)) {
      return { ok: false, errorCode: 'SIGNATURE_MISMATCH', kind: 'PDF', units: [], warningCodes: ['SIGNATURE_MISMATCH'], parserId: 'preflight', parserVersion: '1', ...base };
    }
    if (isEncryptedPdf(file.bytes)) {
      return { ok: false, errorCode: 'FILE_ENCRYPTED', kind: 'PDF', units: [], warningCodes: ['FILE_ENCRYPTED'], parserId: 'preflight', parserVersion: '1', ...base };
    }
    const r = await parsePdf(file.bytes, signal);
    return { ok: r.ok, errorCode: r.errorCode, kind: 'PDF', units: r.units, warningCodes: r.warningCodes, parserId: 'pdfjs-dist', parserVersion: '5.3.31', ...base };
  }

  if (hint === 'PPTX') {
    if (file.name.toLowerCase().endsWith('.pptm')) {
      return { ok: false, errorCode: 'MACRO_UNSUPPORTED', kind: 'PPTX', units: [], warningCodes: ['MACRO_UNSUPPORTED'], parserId: 'preflight', parserVersion: '1', ...base };
    }
    if (!hasZipSignature(file.bytes)) {
      return { ok: false, errorCode: 'SIGNATURE_MISMATCH', kind: 'PPTX', units: [], warningCodes: ['SIGNATURE_MISMATCH'], parserId: 'preflight', parserVersion: '1', ...base };
    }
    const r = await parsePptx(file.bytes);
    return { ok: r.ok, errorCode: r.errorCode, kind: 'PPTX', units: r.units, warningCodes: r.warningCodes, parserId: 'rejoin-pptx', parserVersion: '1', ...base };
  }

  // TEXT: reject binary signatures.
  if (hasPdfSignature(file.bytes) || hasZipSignature(file.bytes)) {
    return { ok: false, errorCode: 'SIGNATURE_MISMATCH', kind: 'TEXT', units: [], warningCodes: ['SIGNATURE_MISMATCH'], parserId: 'preflight', parserVersion: '1', ...base };
  }
  const decoded = decodeUtf8Strict(file.bytes);
  if (!decoded.ok) {
    return { ok: false, errorCode: decoded.code, kind: 'TEXT', units: [], warningCodes: [decoded.code], parserId: 'utf8', parserVersion: '1', ...base };
  }
  const parsed = parsePlainText(decoded.text);
  if (parsed.errorCode) {
    return { ok: false, errorCode: parsed.errorCode, kind: 'TEXT', units: [], warningCodes: [parsed.errorCode], parserId: 'utf8', parserVersion: '1', ...base };
  }
  const aggregate = parsed.units.reduce((s, u) => s + u.text.length, 0);
  if (aggregate > LIMITS.maxUnitsCharsAggregate || parsed.units.length > LIMITS.maxUnitsPerSource) {
    return { ok: false, errorCode: 'ARCHIVE_LIMIT', kind: 'TEXT', units: [], warningCodes: ['ARCHIVE_LIMIT'], parserId: 'utf8', parserVersion: '1', ...base };
  }
  return { ok: true, kind: 'TEXT', units: parsed.units, warningCodes: [], parserId: 'utf8', parserVersion: '1', ...base };
}

export async function extractFromPaste(text: string): Promise<ExtractOutcome> {
  const bytes = new TextEncoder().encode(text.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
  const rawSha256 = await sha256Hex(bytes);
  const parsed = parsePlainText(text);
  if (parsed.errorCode) {
    return { ok: false, errorCode: parsed.errorCode, kind: 'PASTE', units: [], warningCodes: [parsed.errorCode], rawSha256, displayName: 'Pasted text', parserId: 'paste', parserVersion: '1' };
  }
  return { ok: true, kind: 'PASTE', units: parsed.units, warningCodes: [], rawSha256, displayName: 'Pasted text', parserId: 'paste', parserVersion: '1' };
}
