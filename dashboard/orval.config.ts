import { defineConfig } from 'orval';

// Generate against the booted backend's OpenAPI document. No default: a
// missing value throws rather than generating from whatever is running.
const target = process.env.API_DOCS_URL;
if (!target) throw new Error('Missing required environment variable API_DOCS_URL');

export default defineConfig({
  meter: {
    input: { target },
    output: {
      mode: 'tags-split',
      target: './src/api/generated',
      schemas: './src/api/generated/models',
      client: 'fetch',
      clean: true,
      override: {
        mutator: { path: './src/lib/fetcher.ts', name: 'meterFetch' },
      },
    },
  },
});
