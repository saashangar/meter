import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// End-to-end against a running backend and its Postgres. No mocks.
export default defineConfig({
  // the demo parity test runs the dashboard's in-browser store, which reads core from source
  resolve: { alias: { 'meter-core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) } },
  test: {
    include: ['api/**/*.test.ts'],
    testTimeout: 30_000,
  },
});
