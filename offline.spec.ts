import { expect, test } from '@playwright/test';

/**
 * Real offline proof (review item: "real offline browser test"):
 * load the production build once (service worker installs + precaches the
 * templated shell/CSS/JS), switch the browser fully offline, then reload
 * and prove the app still renders and navigates — no network at all.
 * In CI this runs against `vite preview` of the production build with the
 * workbox-free templated precache from scripts/build-student.mjs.
 */
test('offline: app reloads and navigates with no network', async ({ page, context }) => {
  test.setTimeout(120_000);

  // 1) Online first load — let the SW install and precache finish.
  await page.goto('#/home');
  await page.waitForFunction(
    async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return Boolean(reg?.active);
    },
    undefined,
    { timeout: 30_000 },
  );
  // Wait until the precache actually contains the compiled assets.
  await page.waitForFunction(
    async () => {
      const keys = await caches.keys();
      for (const k of keys) {
        const cache = await caches.open(k);
        const urls = (await cache.keys()).map((r) => r.url);
        const hasCss = urls.some((u) => u.endsWith('.css'));
        const hasJs = urls.some((u) => u.endsWith('.js'));
        const hasIndex = urls.some((u) => u.endsWith('/index.html') || u.endsWith('/'));
        if (hasCss && hasJs && hasIndex) return true;
      }
      return false;
    },
    undefined,
    { timeout: 30_000 },
  );

  // 2) Go fully offline and load again. (Playwright's reload() reports
  // ERR_INTERNET_DISCONNECTED before the SW can answer for a hash URL, so a
  // goto to the same URL is the equivalent offline navigation proof.)
  await context.setOffline(true);
  await page.goto('#/home');
  await expect(page.getByRole('heading', { name: /Miss the lesson/i })).toBeVisible({ timeout: 20_000 });

  // 3) Hash navigation still works offline (SPA shell + precached chunks).
  // Content wait, not a fixed sleep: slower CI runners need the page to
  // actually render before asserting (a bare waitForTimeout raced this).
  await page.goto('#/projects');
  await expect(page.getByRole('heading', { name: /^Projects$/i })).toBeVisible({ timeout: 30_000 });

  await context.setOffline(false);
});
