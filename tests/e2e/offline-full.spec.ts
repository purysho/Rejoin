import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

/**
 * R03: full teacher workflow AFTER going offline (cache verified first).
 * Create blank project -> paste-import -> approve excerpt -> lesson ->
 * objective + approve -> catch-up block with a check -> backup download ->
 * reopen project offline and find everything persisted. No network requests
 * beyond the local preview server (served by the service worker).
 */
test('R03 offline full teacher workflow', async ({ page, context }) => {
  test.setTimeout(240_000);

  await page.goto('#/home');
  await page.waitForFunction(
    async () => Boolean((await navigator.serviceWorker.getRegistration())?.active),
    undefined, { timeout: 30_000 },
  );
  await page.waitForFunction(
    async () => {
      for (const k of await caches.keys()) {
        const cache = await caches.open(k);
        const urls = (await cache.keys()).map((r) => r.url);
        if (urls.some((u) => u.endsWith('.css')) && urls.some((u) => u.endsWith('.js')) && urls.some((u) => u.endsWith('/index.html') || u.endsWith('/'))) return true;
      }
      return false;
    },
    undefined, { timeout: 30_000 },
  );

  const external: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('http://127.0.0.1:4173/') && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u);
  });

  await context.setOffline(true);

  // 1) Create a blank project entirely offline.
  await page.goto('#/projects');
  await expect(page.getByRole('heading', { name: /^Projects$/ })).toBeVisible({ timeout: 20_000 });
  await page.locator('#np-title').fill('Offline workflow project');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.locator('body')).toContainText('Offline workflow project', { timeout: 20_000 });

  // 2) Paste-import own material and approve an excerpt.
  await page.getByRole('tab', { name: 'Materials' }).click().catch(() => undefined);
  await page.locator('#paste-text').fill('Class notes: to solve 2 + 3 x 4, multiply first because brackets and multiplication come before addition. Worked example: 2 + 3 x 4 = 14.');
  await page.getByRole('button', { name: 'Import pasted text' }).click();
  await expect(page.getByRole('button', { name: 'Approve this excerpt' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Approve this excerpt' }).first().click();
  await expect(page.locator('body')).toContainText('multiply first', { timeout: 20_000 });

  // 3) Lesson + objective, approve the objective.
  await page.getByRole('tab', { name: 'Lessons & objectives' }).click();
  await page.locator('#new-lesson-title').fill('Order of operations');
  await page.getByRole('button', { name: /Add lesson/ }).click();
  await expect(page.locator('[id^="no-t-"]').first()).toBeVisible({ timeout: 20_000 });
  await page.locator('[id^="no-t-"]').first().fill('Multiply before adding');
  await page.locator('[id^="no-p-"]').first().fill('I can choose the right first step');
  await page.getByRole('button', { name: 'Add objective' }).click();
  await expect(page.getByRole('button', { name: 'Approve objective' }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Approve objective' }).first().click();

  // 4) Catch-up block with an explanation excerpt and a single-choice check.
  await page.getByRole('button', { name: 'Build catch-up block' }).first().click();
  await expect(page.locator('[id^="bb-t-"]').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('[id^="bb-t-"]').first().fill('First-step practice');
  const excerptBox = page.locator('label', { hasText: 'Class notes' }).locator('input[type="checkbox"]').first();
  if (await excerptBox.isVisible().catch(() => false)) await excerptBox.check();
  else await page.locator('input[type="checkbox"]').first().check();
  await page.locator('[id$="-kind"]').first().selectOption('SINGLE_CHOICE');
  await page.locator('[id$="-prompt"]').first().fill('Which comes first in 2 + 3 x 4?');
  await page.locator('[id$="-opt0"]').first().fill('Add 2 + 3');
  await page.locator('[id$="-opt1"]').first().fill('Multiply 3 x 4');
  await page.getByRole('button', { name: 'Create approved block' }).click();
  await expect(page.locator('body')).toContainText('First-step practice', { timeout: 20_000 });

  // 5) Backup download, still offline.
  await page.goto('#/projects');
  await expect(page.getByRole('heading', { name: /^Projects$/ })).toBeVisible({ timeout: 20_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    page.getByRole('button', { name: /Download backup/ }).click(),
  ]);
  mkdirSync('artifacts/r03', { recursive: true });
  const backupPath = 'artifacts/r03/backup.json';
  await download.saveAs(backupPath);
  const parsed = JSON.parse(readFileSync(backupPath, 'utf8')) as { projects?: unknown[]; envelope?: { projects?: unknown[] } };
  const list = parsed.projects ?? parsed.envelope?.projects ?? [];
  expect(Array.isArray(list)).toBe(true);
  expect(list.length).toBeGreaterThan(0);

  // 6) Reopen the project offline: everything persisted in IndexedDB.
  const card = page.locator('.project-card', { hasText: 'Offline workflow project' });
  const link = card.getByRole('link', { name: 'Open project' });
  await expect(link).toBeVisible({ timeout: 20_000 });
  await link.click();
  await expect(page.locator('body')).toContainText('Offline workflow project', { timeout: 20_000 });
  await page.getByRole('tab', { name: 'Lessons & objectives' }).click();
  await expect(page.locator('body')).toContainText('First-step practice', { timeout: 20_000 });

  expect(external).toEqual([]);
  await context.setOffline(false);
});
