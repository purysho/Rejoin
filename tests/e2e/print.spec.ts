import { test, expect } from '@playwright/test';
// pdf.js is already a project dependency; its legacy build runs in Node and
// decodes PDF text properly (ToUnicode CMaps, subset fonts, any encoding),
// unlike a hand-rolled stream scanner which depends on the host fonts.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** Extract all text from a Chromium_printed PDF via pdf.js. */
async function pdfText(buf: Buffer): Promise<string> {
  const data = new Uint8Array(buf);
  const doc = await getDocument({ data, disableFontFace: true }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    pages.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  await doc.destroy();
  return pages.join('\n');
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
  const learnerText = await pdfText(Buffer.from(learnerPdf));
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
  const teacherText = await pdfText(Buffer.from(teacherPdf));
  expect(teacherText).toContain('Practice key');
  expect(teacherPdf.length).toBeGreaterThan(5000);
});
