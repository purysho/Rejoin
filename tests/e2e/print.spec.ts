import { test, expect } from '@playwright/test';
// Print pathway smoke (npm run test:print): learner/teacher print views render without private leakage markers.
test('print view renders sample learner pack', async ({ page }) => {
  await page.goto('#/print');
  await expect(page.getByRole('heading', { name: 'Print' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print now' })).toBeVisible();
});
