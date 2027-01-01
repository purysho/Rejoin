import { LIMITS } from '../model/limits.js';
import { findChildren, findDescendants, parseXmlStrict, type XmlElement } from './xml.js';
import { listZip, readZipEntry, type ZipEntry } from './zip.js';
import type { ExtractUnitDraft } from './text.js';

const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const SLIDE_REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide';
const MAX_XML_BYTES = 8 * 1024 * 1024;

export interface PptxResult {
  ok: boolean;
  errorCode?: string | undefined;
  units: ExtractUnitDraft[];
  warningCodes: string[];
}

function relsMap(entries: ZipEntry[], bytes: Uint8Array, relsPath: string): Promise<Map<string, { target: string; type: string; mode: string }> | { error: string }> {
  const entry = entries.find((e) => e.name === relsPath);
  if (!entry) return Promise.resolve({ error: 'REL_INVALID' });
  return readZipEntry(bytes, entry, MAX_XML_BYTES)
    .then((data) => {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
      const parsed = parseXmlStrict(text);
      if (!parsed.ok) return { error: 'XML_UNSAFE' } as { error: string };
      const map = new Map<string, { target: string; type: string; mode: string }>();
      for (const rel of parsed.root.children.filter((c) => c.tag === 'Relationship')) {
        const id = rel.attrs.get('Id');
        const target = rel.attrs.get('Target') ?? '';
        const type = rel.attrs.get('Type') ?? '';
        const mode = rel.attrs.get('TargetMode') ?? '';
        if (id) map.set(id, { target, type, mode });
      }
      return map;
    })
    .catch(() => ({ error: 'CRC_FAIL' } as { error: string }));
}

function slideText(slideRoot: XmlElement): { text: string; warnings: string[] } {
  const warnings: string[] = ['PPTX_LAYOUT_REVIEW'];
  const lines: string[] = [];

  const collectFromTxBody = (txBody: XmlElement): void => {
    for (const p of findChildren(txBody, 'p')) {
      const paraParts: string[] = [];
      const walkRuns = (el: XmlElement): void => {
        for (const c of el.children) {
          if (c.ns === NS_A && c.tag === 't') paraParts.push(c.text);
          else if (c.ns === NS_A && c.tag === 'br') paraParts.push('\n');
          else walkRuns(c);
        }
      };
      walkRuns(p);
      const para = paraParts.join('');
      if (para.length > 0) lines.push(para);
    }
  };

  const walkShapeTree = (el: XmlElement): void => {
    for (const child of el.children) {
      if (child.ns === NS_P && child.tag === 'sp') {
        for (const tx of findChildren(child, 'txBody')) collectFromTxBody(tx);
      } else if (child.ns === NS_P && child.tag === 'graphicFrame') {
        if (!warnings.includes('TABLE_TEXT_REVIEW')) warnings.push('TABLE_TEXT_REVIEW');
        // Table cells: a:tbl > a:tr > a:tc > a:txBody
        for (const tbl of findDescendants(child, 'tbl')) {
          for (const row of findChildren(tbl, 'tr')) {
            const cells: string[] = [];
            for (const tc of findChildren(row, 'tc')) {
              const cellLines: string[] = [];
              for (const tx of findChildren(tc, 'txBody')) {
                for (const p of findChildren(tx, 'p')) {
                  const parts: string[] = [];
                  const walk = (e: XmlElement): void => {
                    for (const c of e.children) {
                      if (c.ns === NS_A && c.tag === 't') parts.push(c.text);
                      else if (c.ns === NS_A && c.tag === 'br') parts.push('\n');
                      else walk(c);
                    }
                  };
                  walk(p);
                  if (parts.join('').length > 0) cellLines.push(parts.join(''));
                }
              }
              cells.push(cellLines.join('\n'));
            }
            lines.push(cells.join('\t'));
          }
        }
      } else if (child.ns === NS_P && child.tag === 'grpSp') {
        walkShapeTree(child);
      } else if (child.tag === 'pic' || child.tag === 'graphicFrame') {
        if (!warnings.includes('POSSIBLE_MISSING_VISUAL')) warnings.push('POSSIBLE_MISSING_VISUAL');
      }
    }
  };

  const sld = slideRoot.tag === 'sld' ? slideRoot : findDescendants(slideRoot, 'sld')[0];
  if (sld) {
    for (const cSld of findChildren(sld, 'cSld')) {
      for (const spTree of findChildren(cSld, 'spTree')) walkShapeTree(spTree);
    }
    // Chart/picture presence (best effort) -> missing visual warning; chart data never read.
    if (findDescendants(sld, 'chart').length > 0 || findDescendants(sld, 'pic').length > 0) {
      if (!warnings.includes('POSSIBLE_MISSING_VISUAL')) warnings.push('POSSIBLE_MISSING_VISUAL');
    }
  }
  return { text: lines.join('\n'), warnings };
}

export async function parsePptx(bytes: Uint8Array): Promise<PptxResult> {
  const listed = listZip(bytes);
  if (!listed.ok) return { ok: false, errorCode: listed.code, units: [], warningCodes: [listed.code] };
  const entries = listed.entries;
  const byName = new Map(entries.map((e) => [e.name, e]));

  // Macro signal: vbaProject.bin anywhere -> reject.
  if (entries.some((e) => /vbaProject\.bin$/i.test(e.name))) {
    return { ok: false, errorCode: 'MACRO_UNSUPPORTED', units: [], warningCodes: ['MACRO_UNSUPPORTED'] };
  }
  for (const required of ['[Content_Types].xml', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels']) {
    if (!byName.has(required)) return { ok: false, errorCode: 'MISSING_PART', units: [], warningCodes: ['MISSING_PART'] };
  }

  // Content types: must declare presentationml presentation main part; macroEnabled type -> reject.
  try {
    const ctBytes = await readZipEntry(bytes, byName.get('[Content_Types].xml')!, MAX_XML_BYTES);
    const ctText = new TextDecoder('utf-8', { fatal: true }).decode(ctBytes);
    if (/macroEnabled/i.test(ctText)) return { ok: false, errorCode: 'MACRO_UNSUPPORTED', units: [], warningCodes: ['MACRO_UNSUPPORTED'] };
    const ctParsed = parseXmlStrict(ctText);
    if (!ctParsed.ok) return { ok: false, errorCode: 'XML_UNSAFE', units: [], warningCodes: ['XML_UNSAFE'] };
    const overrides = ctParsed.root.children.filter((c) => c.tag === 'Override');
    const presOverride = overrides.find((o) => o.attrs.get('PartName') === '/ppt/presentation.xml');
    const ct = presOverride?.attrs.get('ContentType') ?? '';
    if (!/presentationml\.presentation\.main/.test(ct)) return { ok: false, errorCode: 'FORMAT_UNSUPPORTED', units: [], warningCodes: ['FORMAT_UNSUPPORTED'] };
  } catch (e) {
    const code = e instanceof Error && /CRC/.test(e.message) ? 'CRC_FAIL' : 'MISSING_PART';
    return { ok: false, errorCode: code, units: [], warningCodes: [code] };
  }

  const rels = await relsMap(entries, bytes, 'ppt/_rels/presentation.xml.rels');
  if (rels instanceof Map === false && !(rels instanceof Map)) {
    const code = (rels as { error: string }).error;
    return { ok: false, errorCode: code, units: [], warningCodes: [code] };
  }
  const relMap = rels as Map<string, { target: string; type: string; mode: string }>;

  let presText: string;
  try {
    const presBytes = await readZipEntry(bytes, byName.get('ppt/presentation.xml')!, MAX_XML_BYTES);
    presText = new TextDecoder('utf-8', { fatal: true }).decode(presBytes);
  } catch {
    return { ok: false, errorCode: 'CRC_FAIL', units: [], warningCodes: ['CRC_FAIL'] };
  }
  const presParsed = parseXmlStrict(presText);
  if (!presParsed.ok) return { ok: false, errorCode: 'XML_UNSAFE', units: [], warningCodes: ['XML_UNSAFE'] };
  const sldIdLst = findDescendants(presParsed.root, 'sldIdLst')[0];
  if (!sldIdLst) return { ok: false, errorCode: 'MISSING_PART', units: [], warningCodes: ['MISSING_PART'] };
  const sldIds = findChildren(sldIdLst, 'sldId');
  if (sldIds.length > LIMITS.maxPptxSlides) return { ok: false, errorCode: 'ARCHIVE_LIMIT', units: [], warningCodes: ['ARCHIVE_LIMIT'] };

  const units: ExtractUnitDraft[] = [];
  const warnings = new Set<string>();
  let partial = false;

  for (let idx = 0; idx < sldIds.length; idx++) {
    const sldId = sldIds[idx]!;
    const rid = sldId.attrs.get(`${'r:id'}`) ?? sldId.attrs.get('id') ?? '';
    // r:id may be stored qualified in attrs map as written (e.g. "r:id").
    const relId = rid || ([...sldId.attrs.entries()].find(([k]) => k.endsWith(':id') || k === 'id')?.[1] ?? '');
    const rel = relMap.get(relId);
    const label = `Slide ${idx + 1}`;
    if (!rel) {
      partial = true;
      warnings.add('REL_INVALID');
      units.push({ label, kind: 'SLIDE', text: '', warnings: ['REL_INVALID'], selectable: false });
      continue;
    }
    if (rel.mode === 'External') {
      // External slide target: reject unsafe relation, no network.
      return { ok: false, errorCode: 'REL_EXTERNAL', units: [], warningCodes: ['REL_EXTERNAL'] };
    }
    if (rel.type !== SLIDE_REL_TYPE) {
      partial = true;
      warnings.add('REL_INVALID');
      units.push({ label, kind: 'SLIDE', text: '', warnings: ['REL_INVALID'], selectable: false });
      continue;
    }
    // Resolve target relative to ppt/; must stay inside package.
    const targetPath = rel.target.replace(/^\.\//, '');
    const resolved = targetPath.startsWith('ppt/') ? targetPath : `ppt/${targetPath.replace(/^\.\.\//, '')}`;
    if (resolved.includes('..') || targetPath.startsWith('/')) {
      return { ok: false, errorCode: 'REL_EXTERNAL', units: [], warningCodes: ['REL_EXTERNAL'] };
    }
    const entry = byName.get(resolved);
    if (!entry) {
      partial = true;
      warnings.add('MISSING_PART');
      units.push({ label, kind: 'SLIDE', text: '', warnings: ['MISSING_PART'], selectable: false });
      continue;
    }
    try {
      const data = await readZipEntry(bytes, entry, MAX_XML_BYTES);
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
      const parsed = parseXmlStrict(text);
      if (!parsed.ok) {
        partial = true;
        warnings.add(parsed.code);
        units.push({ label, kind: 'SLIDE', text: '', warnings: [parsed.code], selectable: false });
        continue;
      }
      const showAttr = [...parsed.root.attrs.entries()].find(([k]) => k === 'show')?.[1];
      const hidden = showAttr === '0';
      const { text: slideContent, warnings: slideWarnings } = slideText(parsed.root);
      const unitWarnings = [...slideWarnings];
      if (hidden) {
        partial = true;
        unitWarnings.push('HIDDEN_SLIDE');
        units.push({ label, kind: 'SLIDE', text: '', warnings: unitWarnings, selectable: false, hidden: true });
        continue;
      }
      if (slideContent.trim().length === 0) {
        unitWarnings.push('PPTX_NO_TEXT');
        units.push({ label, kind: 'SLIDE', text: '', warnings: unitWarnings, selectable: false });
        continue;
      }
      for (const w of unitWarnings) warnings.add(w);
      units.push({ label, kind: 'SLIDE', text: slideContent, warnings: unitWarnings, selectable: true });
    } catch {
      partial = true;
      warnings.add('UNIT_PARSE_FAIL');
      units.push({ label, kind: 'SLIDE', text: '', warnings: ['UNIT_PARSE_FAIL'], selectable: false });
    }
  }

  const anySelectable = units.some((u) => u.selectable);
  return {
    ok: anySelectable || units.length > 0,
    units,
    warningCodes: [...warnings, ...(partial ? ['UNIT_PARSE_FAIL'] : [])],
  };
}
