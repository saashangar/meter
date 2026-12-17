import { defineConfig, devices } from '@playwright/test';

// `pnpm shots`: retakes the site's pictures from the running dashboard.
// Not a test run; it writes files (see pictures/pictures.spec.ts).
const baseURL = process.env.TEST_WEB_URL;
if (!baseURL) throw new Error('Missing required environment variable TEST_WEB_URL');

export default defineConfig({
  testDir: 'pictures',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL, contextOptions: { reducedMotion: 'reduce' } },
});
