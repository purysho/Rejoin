import { LIMITS } from '../model/limits.js';
import { assertWellFormedString } from '../model/canonical.js';

export interface ExtractUnitDraft {
  label: string;
  kind: 'PAGE' | 'SLIDE' | 'TEXT_BLOCK';
  text: string;
  warnings: string[];
  selectable: boolean;
  hidden?: boolean;
}

export interface PreflightInput {
  fileName: string;
  sizeBytes: number;
  kindHint: 'TEXT' | 'PDF' | 'PPTX';
}

export type PreflightResult =
  | { ok: true }
  | { ok: false; code: string };

export function sanitizeBasename(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? 'source';
  // Strip control chars; keep letters/numbers common punctuation. Never a path.
  const cleaned = base.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 200) : 'source';
}

export function preflightSize(sizeBytes: number, kindHint: 'TEXT' | 'PDF' | 'PPTX'): PreflightResult {
  const limit = kindHint === 'TEXT' ? LIMITS.maxSourceBytesText : LIMITS.maxSourceBytesPdfPptx;
  if (sizeBytes > limit) return { ok: false, code: 'INPUT_TOO_LARGE' };
  return { ok: true };
}

export function decodeUtf8Strict(bytes: Uint8Array): { ok: true; text: string } | { ok: false; code: string } {
  // Reject null bytes (binary) before decoding.
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0) return { ok: false, code: 'INVALID_UTF8' };
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    let out = text;
    if (out.charCodeAt(0) === 0xfeff) out = out.slice(1); // BOM removal (handled by decoder flag anyway)
    assertWellFormedString(out, 'decoded text');
    return { ok: true, text: out };
  } catch {
    return { ok: false, code: 'INVALID_UTF8' };
  }
}

export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function hasForbiddenControl(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x20 && cp !== 0x0a && cp !== 0x09) return true;
    if (cp === 0x7f) return true;
  }
  return false;
}

/** Split plain text into paragraph units; split overlong units at newlines with SPLIT_LONG_UNIT. */
export function splitPlainText(normalized: string): ExtractUnitDraft[] {
  if (normalized.trim().length === 0) {
    return [{ label: 'Text', kind: 'TEXT_BLOCK', text: '', warnings: ['EMPTY_TEXT'], selectable: false }];
  }
  const units: ExtractUnitDraft[] = [];
  const paragraphs = normalized.split(/\n[ \t]*\n/);
  let index = 0;
  for (const para of paragraphs) {
    const text = para.replace(/^\n+/, '').replace(/\n+$/, '');
    if (text.length === 0) continue;
    index += 1;
    if (text.length <= LIMITS.maxUnitChars) {
      units.push({ label: `Text ${index}`, kind: 'TEXT_BLOCK', text, warnings: [], selectable: true });
    } else {
      // Split at newline boundaries (fallback code point slicing via substring on grapheme-safe positions:
      // newline positions are surrogate-safe).
      let rest = text;
      let part = 0;
      while (rest.length > 0) {
        part += 1;
        if (rest.length <= LIMITS.maxUnitChars) {
          units.push({ label: `Text ${index}.${part}`, kind: 'TEXT_BLOCK', text: rest, warnings: ['SPLIT_LONG_UNIT'], selectable: true });
          break;
        }
        let cut = rest.lastIndexOf('\n', LIMITS.maxUnitChars);
        if (cut <= 0) {
          // Back off to a surrogate-safe boundary.
          cut = LIMITS.maxUnitChars;
          const cu = rest.charCodeAt(cut - 1);
          if (cu >= 0xd800 && cu <= 0xdbff) cut -= 1;
        }
        units.push({ label: `Text ${index}.${part}`, kind: 'TEXT_BLOCK', text: rest.slice(0, cut), warnings: ['SPLIT_LONG_UNIT'], selectable: true });
        rest = rest.slice(cut).replace(/^\n/, '');
      }
    }
  }
  if (units.length === 0) return [{ label: 'Text', kind: 'TEXT_BLOCK', text: '', warnings: ['EMPTY_TEXT'], selectable: false }];
  return units;
}

/** Parse pasted/plain text. `rawText` is post-normalization for PASTE kinds (hash defined on normalized LF). */
export function parsePlainText(raw: string): { units: ExtractUnitDraft[]; normalized: string; errorCode?: string } {
  const normalized = normalizeLineEndings(raw);
  if (hasForbiddenControl(normalized)) return { units: [], normalized, errorCode: 'INVALID_UTF8' };
  try { assertWellFormedString(normalized, 'text'); } catch { return { units: [], normalized, errorCode: 'INVALID_UTF8' }; }
  return { units: splitPlainText(normalized), normalized };
}

/** PDF signature %PDF- within first 1024 bytes. */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, Math.min(1024, bytes.length));
  const needle = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  outer: for (let i = 0; i + needle.length <= head.length; i++) {
    for (let j = 0; j < needle.length; j++) if (head[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

export function hasZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function isEncryptedPdf(bytes: Uint8Array): boolean {
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 1_000_000)));
  return text.includes('/Encrypt');
}
