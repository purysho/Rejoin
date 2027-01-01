import { test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = 'docs/screenshots';

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

test('readme screenshots', async ({ page }) => {
  test.setTimeout(240_000);

  // 01 — Home (hero)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('#/home');
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/01-home.png`, fullPage: true });

  // 02 — Project gallery
  await page.goto('#/projects');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/02-projects.png`, fullPage: true });

  // 03 — Teacher studio: Materials
  await page.goto('#/project/maths-demo');
  await page.waitForTimeout(2500);
  await page.getByRole('tab', { name: 'Materials' }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/03-studio-materials.png`, fullPage: true });

  // 04 — Teacher studio: Lessons & objectives
  await page.getByRole('tab', { name: 'Lessons & objectives' }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/04-studio-lessons.png`, fullPage: true });

  // 05 — Teacher studio: Plan & pack (compute a real plan so the preview shows)
  await page.getByRole('tab', { name: 'Plan & pack' }).click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Compute plan' }).click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/05-studio-plan.png`, fullPage: true });

  // 06 — Teacher studio: Evidence
  await page.getByRole('tab', { name: 'Evidence' }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/06-studio-evidence.png`, fullPage: true });

  // 07 — Pupil practice: first check
  await page.goto('#/student/demo');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/07-student-practice.png`, fullPage: true });

  // 08 — Pupil practice: hint requested, feedback visible
  const hint = page.getByRole('button', { name: /Show hint/i }).first();
  if (await hint.isVisible().catch(() => false)) {
    await hint.click();
    await page.waitForTimeout(700);
  }
  await page.screenshot({ path: `${OUT}/08-student-hint.png`, fullPage: true });

  // 09 — Print packs
  await page.goto('#/print');
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/09-print.png`, fullPage: true });

  // 10 — Help & settings
  await page.goto('#/help');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/10-help.png`, fullPage: true });

  // 11 — Mobile pupil practice
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('#/student/demo');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/11-mobile-student.png`, fullPage: true });

  // 12 — Mobile home
  await page.goto('#/home');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/12-mobile-home.png`, fullPage: true });
});
