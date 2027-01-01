import { describe, expect, it } from 'vitest';
import { extractFromBytes, extractFromPaste } from '../../src/core/extract/extract.js';
import { validateExcerptSpan } from '../../src/core/extract/excerpt.js';
import { crc32, listZip, normalizeZipPath, readZipEntry } from '../../src/core/extract/zip.js';
import { parseXmlStrict } from '../../src/core/extract/xml.js';
import { preflightSize } from '../../src/core/extract/text.js';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Minimal stored-method (method 0) ZIP writer — independent of the parser under test. */
function buildZip(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: number): Uint8Array => new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
  const u32 = (v: number): Uint8Array => new Uint8Array([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff]);
  const cat = (...parts: Uint8Array[]): Uint8Array => {
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  for (const e of entries) {
    const nameB = enc(e.name);
    const crc = crc32(e.data);
    const local = cat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(e.data.length), u32(e.data.length), u16(nameB.length), u16(0), nameB, e.data);
    chunks.push(local);
    central.push(cat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(e.data.length), u32(e.data.length), u16(nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameB));
    offset += local.length;
  }
  const cd = cat(...central);
  const eocd = cat(u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cd.length), u32(offset), u16(0));
  return cat(...chunks, cd, eocd);
}

function buildPdf(pages: Array<string | null>, extra = ''): Uint8Array {
  const objects: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objects.push(`<< /Type /Catalog /Pages 2 0 R >>`);
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`);
  pages.forEach((text, i) => {
    const pageObj = 4 + i * 2;
    const contentObj = pageObj + 1;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentObj} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    const stream = text === null ? '' : `BT /F1 24 Tf 72 720 Td (${text.replace(/([()\\])/g, '\\$1')}) Tj ET`;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(enc(pdf).length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = enc(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${extra} >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc(pdf);
}

const CT = `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>`;
function presXml(order: Array<{ rid: string }>): string {
  const ids = order.map((o, i) => `<p:sldId id="${256 + i}" r:id="${o.rid}"/>`).join('');
  return `<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>${ids}</p:sldIdLst></p:presentation>`;
}
function relsXml(rels: Array<{ id: string; target: string; type?: string; mode?: string }>): string {
  const items = rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type ?? 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide'}" Target="${r.target}"${r.mode ? ` TargetMode="${r.mode}"` : ''}/>`).join('');
  return `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
}
function slideXml(text: string, opts: { hidden?: boolean; table?: boolean; chart?: boolean } = {}): string {
  const body = opts.table
    ? `<p:graphicFrame><a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl></p:graphicFrame>`
    : `<p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const chart = opts.chart ? `<p:graphicFrame><c:chart xmlns:c="x"/></p:graphicFrame>` : '';
  return `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" show="${opts.hidden ? '0' : '1'}"><p:cSld><p:spTree>${body}${chart}</p:spTree></p:cSld></p:sld>`;
}

describe('E01–E06 text intake', () => {
  it('E01 paste CRLF normalized to LF, span exact', async () => {
    const r = await extractFromPaste('First line\r\nSecond line');
    expect(r.ok).toBe(true);
    expect(r.units[0]?.text).toContain('First line\nSecond line');
  });
  it('E02 UTF-8 BOM, curly quotes, superscript, CJK preserved', async () => {
    const text = '\u201CHello\u201D x\u00B2 \u4E2D\u6587';
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...enc(text)]);
    const r = await extractFromBytes({ name: 'notes.txt', bytes });
    expect(r.ok).toBe(true);
    expect(r.units.map((u) => u.text).join('')).toContain(text);
  });
  it('E03 corrupt bytes / binary renamed .txt rejected', async () => {
    const r = await extractFromBytes({ name: 'bad.txt', bytes: new Uint8Array([0xff, 0xfe, 0x00, 0x01]) });
    expect(r.ok).toBe(false);
    expect(r.errorCode).toBe('INVALID_UTF8');
  });
  it('E04 empty source: explicit no text', async () => {
    const r = await extractFromBytes({ name: 'empty.txt', bytes: enc('   \n  ') });
    expect(r.units[0]?.selectable).toBe(false);
    expect(r.units[0]?.warnings).toContain('EMPTY_TEXT');
  });
  it('E05 oversize refused before parse', () => {
    expect(preflightSize(50 * 1024 * 1024 + 1, 'PDF').ok).toBe(false);
    expect(preflightSize(2 * 1024 * 1024 + 1, 'TEXT').ok).toBe(false);
  });
  it('E06 swapped extension/signature mismatch', async () => {
    const pdf = buildPdf(['Hello']);
    expect((await extractFromBytes({ name: 'slides.pptx', bytes: pdf })).errorCode).toBe('SIGNATURE_MISMATCH');
    expect((await extractFromBytes({ name: 'doc.pdf', bytes: enc('not a pdf') })).errorCode).toBe('SIGNATURE_MISMATCH');
  });
});

describe('E07–E10 PDF', () => {
  it('E07 3 pages: order, scan page unsupported, text preserved', async () => {
    const r = await extractFromBytes({ name: 'lesson.pdf', bytes: buildPdf(['Page one text', null, 'Page three text']) });
    expect(r.ok).toBe(true);
    expect(r.units).toHaveLength(3);
    expect(r.units[0]?.text).toContain('Page one text');
    expect(r.units[1]?.selectable).toBe(false);
    expect(r.units[1]?.warnings).toContain('PDF_NO_TEXT');
    expect(r.units[2]?.label).toContain('3');
  });
  it('E08 101 pages refused ARCHIVE_LIMIT', async () => {
    const pages = Array.from({ length: 101 }, (_, i) => `Page ${i + 1}`);
    const r = await extractFromBytes({ name: 'big.pdf', bytes: buildPdf(pages) });
    expect(r.ok).toBe(false);
    expect(r.errorCode).toBe('ARCHIVE_LIMIT');
  });
  it('E09 password-protected PDF FILE_ENCRYPTED', async () => {
    const r = await extractFromBytes({ name: 'locked.pdf', bytes: buildPdf(['Secret'], '/Encrypt << /Filter /Standard >>') });
    expect(r.errorCode).toBe('FILE_ENCRYPTED');
  });
  it('E10 corrupt PDF rejected without units', async () => {
    const r = await extractFromBytes({ name: 'broken.pdf', bytes: enc('%PDF-1.4 garbage not a real document') });
    expect(r.ok).toBe(false);
    expect(r.units).toHaveLength(0);
  });
});

describe('E11–E15 PPTX/ZIP/XML safety', () => {
  it('E11 slide order follows sldIdLst, not entry names', async () => {
    const zip = buildZip([
      { name: '[Content_Types].xml', data: enc(CT) },
      { name: 'ppt/presentation.xml', data: enc(presXml([{ rid: 'rId10' }, { rid: 'rId1' }, { rid: 'rId2' }])) },
      { name: 'ppt/_rels/presentation.xml.rels', data: enc(relsXml([
        { id: 'rId10', target: 'slides/slide21.xml' }, { id: 'rId1', target: 'slides/slide3.xml' }, { id: 'rId2', target: 'slides/slide1.xml' },
      ])) },
      { name: 'ppt/slides/slide1.xml', data: enc(slideXml('FIRST')), },
      { name: 'ppt/slides/slide3.xml', data: enc(slideXml('SECOND')), },
      { name: 'ppt/slides/slide21.xml', data: enc(slideXml('THIRD')), },
    ]);
    const r = await extractFromBytes({ name: 'deck.pptx', bytes: zip });
    expect(r.ok).toBe(true);
    expect(r.units.map((u) => u.text)).toEqual(['THIRD', 'SECOND', 'FIRST']);
  });
  it('E12 hidden slide excluded; speaker-notes sentinel absent', async () => {
    const zip = buildZip([
      { name: '[Content_Types].xml', data: enc(CT) },
      { name: 'ppt/presentation.xml', data: enc(presXml([{ rid: 'rId1' }, { rid: 'rId2' }])) },
      { name: 'ppt/_rels/presentation.xml.rels', data: enc(relsXml([{ id: 'rId1', target: 'slides/slide1.xml' }, { id: 'rId2', target: 'slides/slide2.xml' }])) },
      { name: 'ppt/slides/slide1.xml', data: enc(slideXml('Visible text')) },
      { name: 'ppt/slides/slide2.xml', data: enc(slideXml('HIDDEN_SENTINEL', { hidden: true })) },
      { name: 'ppt/notesSlides/notesSlide1.xml', data: enc(slideXml('NOTES_SENTINEL')) },
    ]);
    const r = await extractFromBytes({ name: 'deck.pptx', bytes: zip });
    const all = r.units.map((u) => u.text).join(' ');
    expect(all).toContain('Visible text');
    expect(all).not.toContain('HIDDEN_SENTINEL');
    expect(all).not.toContain('NOTES_SENTINEL');
    expect(r.units.some((u) => u.hidden === true)).toBe(true);
  });
  it('E13 table text extracted with review warning; chart data not read', async () => {
    const zip = buildZip([
      { name: '[Content_Types].xml', data: enc(CT) },
      { name: 'ppt/presentation.xml', data: enc(presXml([{ rid: 'rId1' }])) },
      { name: 'ppt/_rels/presentation.xml.rels', data: enc(relsXml([{ id: 'rId1', target: 'slides/slide1.xml' }])) },
      { name: 'ppt/slides/slide1.xml', data: enc(slideXml('cell text', { table: true, chart: true })) },
    ]);
    const r = await extractFromBytes({ name: 'deck.pptx', bytes: zip });
    expect(r.units[0]?.text).toContain('cell text');
    expect(r.units[0]?.warnings).toContain('TABLE_TEXT_REVIEW');
    expect(r.units[0]?.warnings).toContain('POSSIBLE_MISSING_VISUAL');
  });
  it('E14 traversal / external rel / duplicate entry rejected', async () => {
    expect(normalizeZipPath('../evil.xml')).toBeNull();
    expect(normalizeZipPath('/abs.xml')).toBeNull();
    expect(normalizeZipPath('a\\b.xml')).toBeNull();
    const dup = buildZip([{ name: 'a.xml', data: enc('x') }, { name: 'a.xml', data: enc('y') }]);
    expect(listZip(dup)).toMatchObject({ ok: false, code: 'ARCHIVE_DUP' });
    const trav = buildZip([{ name: '../evil.xml', data: enc('x') }]);
    expect(listZip(trav)).toMatchObject({ ok: false, code: 'ARCHIVE_PATH' });
    const ext = buildZip([
      { name: '[Content_Types].xml', data: enc(CT) },
      { name: 'ppt/presentation.xml', data: enc(presXml([{ rid: 'rId1' }])) },
      { name: 'ppt/_rels/presentation.xml.rels', data: enc(relsXml([{ id: 'rId1', target: 'https://example.invalid/slide.xml', mode: 'External' }])) },
    ]);
    const r = await extractFromBytes({ name: 'deck.pptx', bytes: ext });
    expect(r.ok).toBe(false);
    expect(r.errorCode).toBe('REL_EXTERNAL');
  });
  it('E15 XXE rejected, CRC mismatch detected, macro parts rejected', async () => {
    expect(parseXmlStrict('<?xml?><!DOCTYPE x [<!ENTITY e "boom">]><a>&e;</a>').ok).toBe(false);
    const zip = buildZip([{ name: 'a.xml', data: enc('hello world') }]);
    const listed = listZip(zip);
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const bad = new Uint8Array(zip);
      const at = bad.indexOf(0x68); // 'h' of hello in local data
      bad[at] = 0x48;
      await expect(readZipEntry(bad, listed.entries[0]!, 1024)).rejects.toThrow(/CRC_FAIL/);
    }
    const macro = buildZip([
      { name: '[Content_Types].xml', data: enc(CT.replace('presentation.main', 'macroEnabled.main')) },
      { name: 'ppt/presentation.xml', data: enc(presXml([{ rid: 'rId1' }])) },
      { name: 'ppt/_rels/presentation.xml.rels', data: enc(relsXml([{ id: 'rId1', target: 'slides/slide1.xml' }])) },
      { name: 'ppt/vbaProject.bin', data: enc('x') },
    ]);
    expect((await extractFromBytes({ name: 'deck.pptx', bytes: macro })).errorCode).toBe('MACRO_UNSUPPORTED');
  });
});

describe('E16–E18 spans and staleness', () => {
  it('E16 cancel signal yields CANCELLED, no units', async () => {
    const r = await extractFromBytes({ name: 'l.pdf', bytes: buildPdf(['Some text here']) }, { cancelled: true });
    expect(r.ok).toBe(false);
    expect(r.errorCode).toBe('CANCELLED');
  });
  it('E17 excerpt span splitting surrogate pair rejected; bounds checked', () => {
    const text = 'a\uD83D\uDE00b'; // a 😀 b
    expect(validateExcerptSpan(text, 2, 3)).toMatchObject({ ok: false, code: 'SPAN_SURROGATE' });
    expect(validateExcerptSpan(text, 1, 2)).toMatchObject({ ok: false, code: 'SPAN_SURROGATE' });
    expect(validateExcerptSpan(text, 1, 3)).toMatchObject({ ok: true });
    expect(validateExcerptSpan(text, 3, 99).ok).toBe(false);
    expect(validateExcerptSpan(text, 2, 2).ok).toBe(false);
  });
  it('E18 edited source yields new hash; frozen excerpt text unchanged', async () => {
    const a = await extractFromBytes({ name: 'same.txt', bytes: enc('Original wording here') });
    const b = await extractFromBytes({ name: 'same.txt', bytes: enc('Edited wording here!') });
    expect(a.rawSha256).not.toBe(b.rawSha256);
    const frozen = a.units[0]!.text;
    expect(validateExcerptSpan(frozen, 0, 8)).toMatchObject({ ok: true, excerptText: 'Original' });
  });
});
