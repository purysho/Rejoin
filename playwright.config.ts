import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // One retry on CI only: runner/browser startup flakes should not mask a
  // real regression, and a genuinely broken test still fails both attempts.
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.E2E_BASE ?? 'http://127.0.0.1:4173/Rejoin/',
    trace: 'retain-on-failure',
    // GitHub ubuntu runners: Chromium's sandbox and the small /dev/shm are
    // known headless-launch failure modes; these flags are CI-only.
    launchOptions: process.env.CI
      ? { args: ['--no-sandbox', '--disable-dev-shm-usage'] }
      : {},
  },
  webServer: process.env.E2E_BASE ? undefined : {
    command: 'npm run build:student && npx vite preview --port 4173 --host 127.0.0.1 --base /Rejoin/',
    url: 'http://127.0.0.1:4173/Rejoin/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
