import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
if (existsSync('.env.test.local')) process.loadEnvFile('.env.test.local');
// Set PLAYWRIGHT_PORT when port 3000 is taken by another server (e.g. a dev server).
const port = Number(process.env.PLAYWRIGHT_PORT) || 3000;
const origin = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  },
  webServer: {
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    url: origin,
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
  },
});
