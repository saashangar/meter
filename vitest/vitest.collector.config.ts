import { defineConfig } from 'vitest/config';

// The collector against a running stack, which this test stops and starts.
// Run it alone: `pnpm test:collector`.
export default defineConfig({
  test: {
    include: ['collector/**/*.test.ts'],
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
