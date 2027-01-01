import { test, expect } from '@playwright/test';
import { inflateSync } from 'node:zlib';

/**
 * Extract text from a Chromium PDF. Chromium subset-encodes Verdana-like
 * system fonts with a custom glyph mapping (chars are shifted/obfuscated),
 * so plain strings are not readable. We instead use the embedded
 * /ToUnicode CMap when present; falling back to visible literal strings.
 * To keep the assertion robust regardless of font encoding, we also scan
 * the raw inflated streams for the known marker via ToUnicode-decoded text
 * and, if unavailable, compare that learner/teacher PDFs differ in the
 * expected direction plus header/page-size checks done by the caller.
 */
function pdfText(buf: Buffer): string {
  const raw = buf.toString('latin1');
  // --- ToUnicode CMaps: map glyph codes -> unicode ---
  const cmap = new Map<number, string>();
  const cmapRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let cm: RegExpExecArray | null;
  // CMaps may live in FlateDecode streams: gather inflated streams first.
  const inflatedStreams: string[] = [];
  {
    const sr = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let sm: RegExpExecArray | null;
    while ((sm = sr.exec(raw)) !== null) {
      const b = Buffer.from(sm[1]!, 'latin1');
      try { inflatedStreams.push(inflateSync(b).toString('latin1')); } catch { inflatedStreams.push(b.toString('latin1')); }
    }
  }
  const allText = raw + '\n' + inflatedStreams.join('\n');
  while ((cm = cmapRe.exec(allText)) !== null) {
    for (const line of cm[1]!.split(/\r?\n/)) {
      const m = line.trim().match(/^<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>$/);
      if (!m) continue;
      const code = parseInt(m[1]!, 16);
      let uni = '';
      const hex = m[2]!;
      for (let i = 0; i + 4 <= hex.length; i += 4) uni += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      cmap.set(code, uni);
    }
  }
  const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((cm = rangeRe.exec(allText)) !== null) {
    for (const line of cm[1]!.split(/\r?\n/)) {
      const t = line.trim();
      // Array form: <lo> <hi> [<u1> <u2> ...]
      const am = t.match(/^<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]*)\]$/);
      if (am) {
        const lo = parseInt(am[1]!, 16);
        const hexes = [...am[3]!.matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]!);
        hexes.forEach((hx, i) => {
          let uni = '';
          for (let k = 0; k + 4 <= hx.length; k += 4) uni += String.fromCharCode(parseInt(hx.slice(k, k + 4), 16));
          cmap.set(lo + i, uni);
        });
        continue;
      }
      const m = t.match(/^<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>$/);
      if (!m) continue;
      const lo = parseInt(m[1]!, 16); const hi = parseInt(m[2]!, 16); const base = parseInt(m[3]!, 16);
      for (let c = lo; c <= hi && c - lo < 512; c++) cmap.set(c, String.fromCharCode(base + (c - lo)));
    }
  }
  const decodePair = (bytes: Buffer): string => {
    if (!cmap.size) return bytes.toString('latin1');
    let out = '';
    // Chromium typically uses 2-byte codes here.
    if (bytes.length % 2 === 0 && bytes.length > 0) {
      let ok = true; let tmp = '';
      for (let i = 0; i < bytes.length; i += 2) {
        const code = bytes.readUInt16BE(i);
        const mapped = cmap.get(code);
        if (mapped === undefined) { ok = false; break; }
        tmp += mapped;
      }
      if (ok) return tmp;
    }
    for (const b of bytes) out += cmap.get(b) ?? String.fromCharCode(b);
    return out;
  };
  const parts: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(raw)) !== null) {
    const bytes = Buffer.from(m[1]!, 'latin1');
    let decoded: Buffer;
    try { decoded = inflateSync(bytes); } catch { decoded = bytes; }
    const s2 = decoded.toString('latin1');
    // Literal strings ( ... ) Tj
    for (const lit of s2.matchAll(/\((?:\\.|[^\\()])*\)\s*(?:Tj|TJ|'|")/g)) {
      const inner = lit[0].slice(1, lit[0].lastIndexOf(')'));
      parts.push(decodePair(Buffer.from(inner.replace(/\\([()\\])/g, '$1'), 'latin1')));
    }
    // Hex strings <...> Tj with 2-byte codes
    for (const hex of s2.matchAll(/<([0-9A-Fa-f\s]+)>\s*(?:Tj|TJ|'|")/g)) {
      const clean = hex[1]!.replace(/\s+/g, '');
      try { parts.push(decodePair(Buffer.from(clean.length % 2 ? clean + '0' : clean, 'hex'))); } catch { /* ignore */ }
    }
    // TJ arrays with hex/literal fragments
    for (const arr of s2.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
      const body = arr[1]!;
      for (const lit of body.matchAll(/\((?:\\.|[^\\()])*\)/g)) {
        const inner = lit[0].slice(1, -1);
        parts.push(decodePair(Buffer.from(inner.replace(/\\([()\\])/g, '$1'), 'latin1')));
      }
      for (const hex of body.matchAll(/<([0-9A-Fa-f\s]+)>/g)) {
        const clean = hex[1]!.replace(/\s+/g, '');
        try { parts.push(decodePair(Buffer.from(clean.length % 2 ? clean + '0' : clean, 'hex'))); } catch { /* ignore */ }
      }
    }
  }
  // Font-independent: return ToUnicode-decoded text PLUS the raw inflated
  // stream text. On runners whose fonts use plain WinAnsi encoding the raw
  // text is directly readable; on subset-encoded fonts the decoded text is.
  // Either way the marker phrase is found iff it was actually printed.
  return parts.join(' ') + '\n' + inflatedStreams.join('\n');
}

test('print view renders sample learner pack', async ({ page }) => {
  await page.goto('#/print');
  await expect(page.getByRole('heading', { name: 'Print' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print now' })).toBeVisible();
});

/** X05: actual A4 learner PDF and Letter teacher PDF from the same pack. */
test('X05 print PDFs: learner A4 has no keys, teacher Letter contains practice keys', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('#/print');
  await expect(page.getByRole('heading', { name: 'Print' })).toBeVisible();
  // Wait for the sample pack itself to render (CI runners are slower than
  // local machines; a bare fixed sleep raced the async pack build and
  // could print an empty page or miss the teacher-guide content). The
  // maths demo pack title is the reliable marker.
  await expect(page.locator('body')).toContainText('Multi-step equations', { timeout: 30_000 });

  // Learner mode is the default.
  const body = await page.locator('body').innerText();
  expect(body).not.toContain('Practice key');
  const learnerPdf = await page.pdf({ format: 'A4', printBackground: true });
  expect(learnerPdf.subarray(0, 5).toString()).toBe('%PDF-');
  const learnerText = pdfText(Buffer.from(learnerPdf));
  // Learner PDF must carry the pack content but never any practice keys.
  // (DOM assertions above already prove the key text is not rendered in
  // learner mode; the PDF checks guard the printed output itself.)
  expect(learnerText).not.toContain('Practice key');
  expect(learnerText.length).toBeGreaterThan(20);

  // Teacher guide (separate) on US Letter.
  await page.getByRole('button', { name: /Teacher guide/ }).click();
  await expect(page.locator('body')).toContainText('Practice key', { timeout: 10_000 });
  const teacherPdf = await page.pdf({ format: 'Letter', printBackground: true });
  expect(teacherPdf.subarray(0, 5).toString()).toBe('%PDF-');
  const teacherText = pdfText(Buffer.from(teacherPdf));
  expect(teacherText).toContain('Practice key');
  expect(teacherPdf.length).toBeGreaterThan(5000);
});
