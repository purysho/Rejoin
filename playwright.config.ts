import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: { baseURL: process.env.E2E_BASE ?? 'http://127.0.0.1:4173/Rejoin/', trace: 'retain-on-failure' },
  webServer: process.env.E2E_BASE ? undefined : {
    command: 'npm run build:student && npx vite preview --port 4173 --host 127.0.0.1 --base /Rejoin/',
    url: 'http://127.0.0.1:4173/Rejoin/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
