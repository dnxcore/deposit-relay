import { defineConfig } from '@playwright/test';

// A real browser and real testnet transactions: nothing is mocked. It needs the network, and
// friendbot to hand out test accounts.
export default defineConfig({
  testDir: 'tests',
  timeout: 300_000,
  expect: { timeout: 60_000 },
  workers: 1,
  // Testnet is shared and occasionally slow; a second failure is a real one.
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://localhost:5618',
    actionTimeout: 60_000,
    trace: 'retain-on-failure',
  },
  webServer: {
    // Its own server, even when `npm run dev` is already up.
    command: 'npx vite web --port 5618 --strictPort --bypass-lock',
    url: 'http://localhost:5618',
    reuseExistingServer: false,
  },
});
