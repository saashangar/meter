import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';
import { requireEnv } from './src/env';

// Local runs read backend/.env; containers get the same keys from compose.
config({ path: '.env' });

export const PG_DATABASE_URL = requireEnv('DATABASE_URL');

export default defineConfig({
  schema: './src/modules/drizzle/schema.ts',
  out: './src/modules/drizzle/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: PG_DATABASE_URL,
  },
});
