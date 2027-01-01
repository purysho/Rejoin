import { test } from '@playwright/test';
import { readFileSync } from 'node:fs';
// axe-core is injected into the page (no @axe-core/playwright dependency added).
const axeSource = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const shots = [
  ['home', '#/home'], ['projects', '#/projects'], ['project-maths', '#/project/maths-demo'],
  ['student-demo', '#/student/demo'], ['print', '#/print'], ['help', '#/help'],
] as const;
for (const [name, hash] of shots) {
  test(`screenshot+axe ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hash);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `artifacts/screenshots/${name}-1440.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(hash);
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `artifacts/screenshots/${name}-390.png`, fullPage: true });
    await page.route('**/axe-inject.js', (r) => r.fulfill({ contentType: 'text/javascript', body: axeSource }));
    await page.evaluate(async (src: string) => {
      const el = document.createElement('script'); el.src = src; document.head.appendChild(el);
      await new Promise((res, rej) => { el.onload = res; el.onerror = rej; });
    }, 'axe-inject.js').catch(() => undefined);
    const results = await page.evaluate(async () => await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; impact: string | null; nodes: unknown[] }> }> } }).axe.run({}));
    const summary = results.violations.map((v: { id: string; impact: string | null; nodes: unknown[] }) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`).join('; ');
    test.info().annotations.push({ type: 'axe', description: `${name}: ${summary || 'no violations'}` });
  });
}
