import { defineConfig, devices } from '@playwright/test';

// Runs against a running dashboard, which proxies /api to a running backend.
const baseURL = process.env.TEST_WEB_URL;
if (!baseURL) throw new Error('Missing required environment variable TEST_WEB_URL');

export default defineConfig({
  testDir: 'tests',
  timeout: 30_000,
  // several files change the seeded Doug's Dental and put him back: one worker keeps them from racing
  workers: 1,
  reporter: [['list']],
  use: { baseURL },
  projects: [
    {
      name: 'desktop',
      // the pulse on the worst row never settles; reduced motion lets clicks land
      use: { ...devices['Desktop Chrome'], contextOptions: { reducedMotion: 'reduce' } },
    },
  ],
});
