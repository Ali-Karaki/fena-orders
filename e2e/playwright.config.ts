import { defineConfig, devices } from '@playwright/test';

/**
 * One customer journey on a desktop and a phone viewport (plan J4), against the running app:
 * web on :5173, with the Orders API, worker and Notifications stub behind it. If nothing is
 * running, `npm run dev` is started. Set PW_CHANNEL=chrome to use an installed Google Chrome
 * instead of Playwright's own browser.
 */
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'phone', use: { ...devices['Pixel 7'], channel } },
  ],
  webServer: {
    command: 'npm run dev',
    cwd: '..',
    // Through the web app's proxy: ready only once the web app and the Orders API both answer.
    url: 'http://localhost:5173/api/health',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
