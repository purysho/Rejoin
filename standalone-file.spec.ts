/**
 * X03/R02: real generated standalone pupil .html opened from file:// in a
 * fresh browser context with network disabled. Completes checks (single
 * choice + numeric), downloads a result, verifies it with the same core
 * code, and proves DUPLICATE / CONFLICT handling. Also asserts the
 * standalone file makes no network requests and leaks no teacher metadata.
 */
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildFourFormatPack } from '../fixtures/four-format-pack.js';
import { standaloneHtml } from '../../src/app/Studio.js';
import { parseAndVerifyResult, classifyImport, buildResult } from '../../src/core/reconnect/reconnect.js';

test('X03 standalone file:// round-trip', async ({ browser }) => {
  test.setTimeout(120_000);
  const pack = await buildFourFormatPack();
  const html = standaloneHtml(pack);
  expect(html).not.toContain('PRIVATE_SENTINEL');
  expect(html).not.toContain('Objective a');
  expect(html).not.toContain('p-four');
  expect(html.toLowerCase()).not.toContain('http://');
  expect(html.toLowerCase()).not.toContain('https://');
  // Shared bundle, not the old duplicated vanilla player (its unique
  // inline state/prog implementation and result builder are gone; the
  // shared rational code legitimately contains a gcd helper).
  expect(html).not.toContain('state.prog[');
  expect(html).not.toContain("resultId:'result_'");
  expect(html).toContain('Prepare result file');
  expect(html).toContain('pupilReduce');

  const dir = 'artifacts/x03';
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'pupil-standalone.html');
  writeFileSync(file, html, 'utf8');
  const url = pathToFileURL(join(process.cwd(), file)).href;
  expect(url.startsWith('file://')).toBe(true);

  const ctx = await browser.newContext({ acceptDownloads: true });
  await ctx.setOffline(true);
  const page = await ctx.newPage();
  const external: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('file://') && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u);
  });
  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'Four-format practice' })).toBeVisible({ timeout: 15_000 });

  const total = pack.activities.length;
  for (let i = 0; i < total; i++) {
    const t = (await page.locator('#app').innerText()).toLowerCase();
    const kind = pack.activities[i]!.check?.type ?? 'NONE';
    if (kind === 'SINGLE_CHOICE') {
      // wrong first (o1 = Add), then correct (o2 = Multiply), with a hint first.
      await page.getByRole('button', { name: 'Show hint' }).click();
      await page.locator('label', { hasText: 'Add' }).first().click();
      await page.getByRole('button', { name: 'Check my answer' }).click();
      // Feedback must render before the second attempt on slow CI runners.
      await expect(page.locator('#app')).not.toContainText('Matched the practice key', { timeout: 10_000 });
      await page.locator('label', { hasText: 'Multiply' }).first().click();
      await page.getByRole('button', { name: 'Check my answer' }).click();
      await expect(page.locator('#app')).toContainText('Matched the practice key', { timeout: 5000 });
    } else if (kind === 'EXACT_NUMERIC') {
      await page.locator('input[type="text"]').fill('28/2');
      await page.getByRole('button', { name: 'Check my answer' }).click();
      await expect(page.locator('#app')).toContainText('Matched the practice key', { timeout: 5000 });
    } else if (kind === 'HUMAN_CHECK') {
      await page.getByRole('button', { name: 'I tried this' }).click();
      await page.waitForTimeout(300);
    } else if (kind === 'ORDER_SEQUENCE') {
      // Leave in shown order, submit (records first attempt), then move on.
      await page.getByRole('button', { name: 'Check my answer' }).click();
      await page.waitForTimeout(300);
    } else {
      expect(t.length).toBeGreaterThan(0);
      const tried = page.getByRole('button', { name: 'Mark as tried' });
      if (await tried.isVisible().catch(() => false)) await tried.click();
      await page.waitForTimeout(200);
    }
    if (i < total - 1) {
      await page.getByRole('button', { name: 'Next' }).click();
      await page.waitForTimeout(250);
    }
  }
  expect(external).toEqual([]);

  // Two-step download: Prepare renders the result, then Download saves it.
  await page.getByRole('button', { name: 'Prepare result file' }).click();
  await expect(page.getByRole('button', { name: 'Download result file' })).toBeVisible({ timeout: 10_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Download result file' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/rejoin-result/);
  const dlPath = join(dir, 'result.json');
  await download.saveAs(dlPath);
  expect(existsSync(dlPath)).toBe(true);
  await ctx.close();

  const resJson = readFileSync(dlPath, 'utf8');
  expect(resJson).not.toContain('28/2');
  const parsed = await parseAndVerifyResult(resJson);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error('result failed verification');
  expect(parsed.result.packId).toBe(pack.packId);
  expect(classifyImport(parsed.result, pack, [])).toMatchObject({ status: 'IMPORTED' });
  expect(classifyImport(parsed.result, pack, [parsed.result])).toMatchObject({ status: 'DUPLICATE' });

  // CONFLICT: same resultId, different observations, valid hash.
  const conflictEntries = parsed.result.progress.map((p, i) =>
    i === 0 ? { ...p, visited: !p.visited, skipped: p.visited } : p);
  const conflict = await buildResult(pack, conflictEntries as never, parsed.result.appVersion, parsed.result.resultId);
  expect(classifyImport(conflict, pack, [parsed.result])).toMatchObject({ status: 'CONFLICT' });
  // SAME_OBSERVATIONS: different resultId, identical observations.
  const again = await buildResult(pack, parsed.result.progress as never, parsed.result.appVersion, 'result_other_99');
  expect(classifyImport(again, pack, [parsed.result])).toMatchObject({ status: 'SAME_OBSERVATIONS' });
});
