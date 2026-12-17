import { defineConfig } from 'vitest/config';

// End-to-end against a running backend and its Postgres. No mocks.
export default defineConfig({
  test: {
    include: ['api/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
