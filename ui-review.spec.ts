import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
// axe-core is injected into the page (no @axe-core/playwright dependency added).
import { mkdirSync } from 'node:fs';
// GitHub runners start from a clean checkout where artifacts/screenshots/
// does not exist yet; page.screenshot() does not create parent folders.
test.beforeAll(() => mkdirSync('artifacts/screenshots', { recursive: true }));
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
    // Inject via Runtime.evaluate (not a <script src>): the strict CSP
    // (script-src 'self') blocks inline script elements, and the app's
    // service worker intercepts requests so route fulfilment never fires.
    // A string evaluate runs in page context regardless of CSP/SW.
    await page.evaluate(axeSource);
    const results = await page.evaluate(async () => await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; impact: string | null; nodes: unknown[] }> }> } }).axe.run({}));
    const summary = results.violations.map((v: { id: string; impact: string | null; nodes: unknown[] }) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`).join('; ');
    test.info().annotations.push({ type: 'axe', description: `${name}: ${summary || 'no violations'}` });
    const serious = results.violations.filter((v: { impact: string | null }) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious, `${name} serious/critical axe violations: ${summary}`).toEqual([]);
  });
}
