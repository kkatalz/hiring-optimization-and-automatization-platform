import { defineConfig, devices } from '@playwright/test';

const TEST_PORT = 5174;
const TEST_BASE_URL = `http://localhost:${TEST_PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI), // Fail CI immediately if test.only was accidentally committed
  retries: process.env.CI ? 2 : 0, // Retry up to 2 times in CI; 0 locally so bugs surface immediately
  workers: process.env.CI ? 2 : undefined,
  reporter: [['html', { open: 'never' }]],

  use: {
    baseURL: TEST_BASE_URL,
    trace: 'on-first-retry', // Record a full interactive trace (DOM, network, console, screenshots) on retry
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }, // Emulate a standard 1280x720 desktop Chrome viewport & user-agent
    },
  ],

  // Automatically start Vite before tests run and stop it when tests finish
  webServer: {
    command: `npm run dev -- --port ${TEST_PORT} --strictPort`,
    url: TEST_BASE_URL,
    reuseExistingServer: !process.env.CI,
    env: {
      VITE_API_URL: `${TEST_BASE_URL}/api`,
    },
  },
});
