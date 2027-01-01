import { LIMITS } from '../model/limits.js';
import type { ExtractUnitDraft } from './text.js';

export interface PdfResult {
  ok: boolean;
  errorCode?: string | undefined;
  units: ExtractUnitDraft[];
  warningCodes: string[];
}

const MAX_RUNS_PER_PAGE = 10_000;

interface isEvalSupportedOption { isEvalSupported?: boolean }

async function loadPdfJs(): Promise<typeof import('pdfjs-dist')> {
  // Browser: standard bundled build. Node (tests): legacy build avoids DOMMatrix.
  const isNode = typeof (globalThis as unknown as { window?: unknown }).window === 'undefined';
  if (isNode) return import('pdfjs-dist/legacy/build/pdf.mjs');
  return import('pdfjs-dist');
}

export async function parsePdf(bytes: Uint8Array, signal?: { cancelled: boolean }): Promise<PdfResult> {
  const pdfjs = await loadPdfJs();
  const workerSrc = (globalThis as unknown as { __REJOIN_PDF_WORKER__?: string }).__REJOIN_PDF_WORKER__;
  if (workerSrc && 'GlobalWorkerOptions' in pdfjs) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  }
  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']> | null = null;
  try {
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      disableFontFace: true,
      disableHistory: true,
    } as Parameters<typeof pdfjs.getDocument>[0] & isEvalSupportedOption);
    doc = await loadingTask.promise;
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/password|encrypted/i.test(msg)) return { ok: false, errorCode: 'FILE_ENCRYPTED', units: [], warningCodes: ['FILE_ENCRYPTED'] };
    return { ok: false, errorCode: 'UNIT_PARSE_FAIL', units: [], warningCodes: ['UNIT_PARSE_FAIL'] };
  }

  try {
    const numPages = doc.numPages;
    if (numPages > LIMITS.maxPdfPages) {
      return { ok: false, errorCode: 'ARCHIVE_LIMIT', units: [], warningCodes: ['ARCHIVE_LIMIT'] };
    }
    const units: ExtractUnitDraft[] = [];
    const warningSet = new Set<string>();
    let partial = false;
    let totalChars = 0;

    for (let pageNo = 1; pageNo <= numPages; pageNo++) {
      if (signal?.cancelled) return { ok: false, errorCode: 'CANCELLED', units: [], warningCodes: ['CANCELLED'] };
      const label = `PDF page ${pageNo}`;
      try {
        const page = await doc.getPage(pageNo);
        const content = await page.getTextContent();
        const items = content.items;
        if (items.length > MAX_RUNS_PER_PAGE) {
          partial = true;
          warningSet.add('UNIT_PARSE_FAIL');
          units.push({ label, kind: 'PAGE', text: '', warnings: ['UNIT_PARSE_FAIL'], selectable: false });
          page.cleanup();
          continue;
        }
        let text = '';
        let prevStr = '';
        for (const item of items) {
          if (!('str' in item)) continue;
          const s = item.str;
          if (s.length === 0) { if (item.hasEOL) text += '\n'; continue; }
          if (text.length > 0 && !item.hasEOL) {
            const needsSpace = prevStr.length > 0 && !/\s$/.test(prevStr) && !/^\s/.test(s);
            if (needsSpace) text += ' ';
          }
          text += s;
          if (item.hasEOL) text += '\n';
          prevStr = s;
          if (signal?.cancelled) return { ok: false, errorCode: 'CANCELLED', units: [], warningCodes: ['CANCELLED'] };
        }
        text = text.replace(/\n{3,}/g, '\n\n').trim();
        totalChars += text.length;
        if (totalChars > LIMITS.maxUnitsCharsAggregate) {
          return { ok: false, errorCode: 'ARCHIVE_LIMIT', units: [], warningCodes: ['ARCHIVE_LIMIT'] };
        }
        // Bounded operator scan for images (best effort, cheap): getOperatorList may be heavy; skip on large docs.
        const pageWarnings: string[] = ['PDF_LAYOUT_REVIEW', 'VISUAL_COMPLETENESS_UNKNOWN'];
        if (text.length === 0) {
          pageWarnings.push('PDF_NO_TEXT');
          units.push({ label, kind: 'PAGE', text: '', warnings: pageWarnings, selectable: false });
        } else {
          // Heterogeneous x positions hint at complex layout (warning only).
          let complex = false;
          let prevX: number | null = null;
          for (const item of items) {
            if (!('transform' in item)) continue;
            const x = item.transform[4] ?? 0;
            if (prevX !== null && Math.abs(x - prevX) > 400) complex = true;
            prevX = x;
          }
          if (complex) pageWarnings.push('COMPLEX_LAYOUT');
          if (text.length > LIMITS.maxUnitChars) {
            // Split at line boundaries, keep all text, note split.
            let rest = text;
            let part = 0;
            const baseLabel = label;
            while (rest.length > LIMITS.maxUnitChars) {
              part += 1;
              let cut = rest.lastIndexOf('\n', LIMITS.maxUnitChars);
              if (cut <= 0) cut = LIMITS.maxUnitChars;
              units.push({ label: `${baseLabel} (${part})`, kind: 'PAGE', text: rest.slice(0, cut), warnings: [...pageWarnings, 'SPLIT_LONG_UNIT'], selectable: true });
              rest = rest.slice(cut).replace(/^\n/, '');
            }
            units.push({ label: `${baseLabel} (${part + 1})`, kind: 'PAGE', text: rest, warnings: [...pageWarnings, 'SPLIT_LONG_UNIT'], selectable: true });
          } else {
            units.push({ label, kind: 'PAGE', text, warnings: pageWarnings, selectable: true });
          }
        }
        for (const w of pageWarnings) warningSet.add(w);
        page.cleanup();
      } catch {
        partial = true;
        warningSet.add('UNIT_PARSE_FAIL');
        units.push({ label, kind: 'PAGE', text: '', warnings: ['UNIT_PARSE_FAIL'], selectable: false });
      }
    }

    if (units.length > LIMITS.maxUnitsPerSource) {
      return { ok: false, errorCode: 'ARCHIVE_LIMIT', units: [], warningCodes: ['ARCHIVE_LIMIT'] };
    }
    return { ok: true, units, warningCodes: [...warningSet, ...(partial ? ['UNIT_PARSE_FAIL'] : [])] };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}
