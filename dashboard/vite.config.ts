import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

function required(env: Record<string, string>, name: string) {
  const value = env[name];
  if (!value) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return value;
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // The production build needs no ports: it is served behind the same origin as /api.
  const server =
    command === 'serve'
      ? {
          port: Number(required(env, 'DASHBOARD_PORT')),
          strictPort: true,
          proxy: { '/api': required(env, 'API_URL') },
        }
      : undefined;
  return {
    plugins: [react()],
    // The shared math is read from source, so the dashboard and the API run the same code.
    resolve: { alias: { 'meter-core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) } },
    server,
    preview: server,
  };
});
