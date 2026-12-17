import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

function required(env: Record<string, string>, name: string) {
  const value = env[name];
  if (!value) throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  return value;
}

export default defineConfig(({ command, mode, isSsrBuild }) => {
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
    // the landing's sample month is the month it was built in
    define: { __BUILD_MONTH__: JSON.stringify(new Date().toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })) },
    // The shared math is read from source, so the dashboard and the API run the same code.
    resolve: { alias: { 'meter-core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) } },
    server,
    preview: server,
    // four pages: the landing at /, the demo at /demo/, the console at /app/, and a buyer's link at /p/
    // (the SSR build renders the landing only; scripts/prerender.mjs puts it in index.html)
    build: isSsrBuild ? undefined : {
      rollupOptions: {
        input: {
          landing: fileURLToPath(new URL('index.html', import.meta.url)),
          demo: fileURLToPath(new URL('demo/index.html', import.meta.url)),
          app: fileURLToPath(new URL('app/index.html', import.meta.url)),
          buyer: fileURLToPath(new URL('p/index.html', import.meta.url)),
        },
      },
    },
  };
});
