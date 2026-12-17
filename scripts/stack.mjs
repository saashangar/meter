// Runs a test command against one running stack, named once, and says which.
//
//   node scripts/stack.mjs <command...>
//
// The target is the compose project in METER_STACK (default: the one
// `docker compose up` makes from this folder). Its published ports are read
// from Docker, so a stack on other ports needs no edits. To test a stack
// that isn't compose (say `pnpm dev`), set the URLs yourself instead:
// TEST_API_URL, TEST_WEB_URL, TEST_DATABASE_URL, and for the webhook and
// lever tests TEST_RECEIVER_URL, TEST_HOOK_BASE and TEST_HOOK_SECRET.
//
// Those tests need the receiver, a stand-in for the founder's app
// (vitest/receiver/receiver.mjs), and an API that trusts it: `make up.test`.
// TEST_RECEIVER_URL is where the tests read it, TEST_HOOK_BASE where the API
// calls it (a host the API lists in HOOK_PRIVATE_HOSTS), and
// TEST_HOOK_SECRET is the API's HOOK_SECRET.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const command = process.argv.slice(2);
if (!command.length) {
  console.error('usage: node scripts/stack.mjs <command...>');
  process.exit(2);
}

const env = { ...process.env };
env.ADMIN_API_KEY ??= 'local-admin-key';

if (!env.TEST_API_URL) {
  const project = env.METER_STACK ?? env.COMPOSE_PROJECT_NAME ?? basename(here);
  const port = (service, inside) => {
    try {
      const out = execFileSync('docker', ['compose', '-p', project, 'port', service, String(inside)], {
        cwd: here,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      return out.slice(out.lastIndexOf(':') + 1);
    } catch {
      return null;
    }
  };
  const api = port('api', 5180);
  if (!api) {
    console.error(
      `No running stack "${project}" with an api service. Start one with \`docker compose up --build -d --wait\`, ` +
        'name another with METER_STACK=<compose project> (`docker compose ls` lists them), or set TEST_API_URL.',
    );
    process.exit(1);
  }
  const web = port('web', 80);
  const db = port('db', 5432);
  env.TEST_API_URL = `http://127.0.0.1:${api}/api/v1`;
  if (web) env.TEST_WEB_URL ??= `http://127.0.0.1:${web}`;
  if (db) env.TEST_DATABASE_URL ??= `postgresql://postgres:postgres@127.0.0.1:${db}/postgres`;
  const receiver = port('receiver', 8080);
  if (receiver) {
    env.TEST_RECEIVER_URL ??= `http://127.0.0.1:${receiver}`;
    env.TEST_HOOK_BASE ??= 'http://receiver:8080';
    // compose's local signing secret; a stack with its own sets TEST_HOOK_SECRET
    env.TEST_HOOK_SECRET ??= 'local-hook-secret';
  }
  env.API_DOCS_URL ??= `http://127.0.0.1:${api}/docs-json`;
  // the collector test stops and starts this stack's api
  env.TEST_STACK ??= project;
  console.log(
    `stack ${project}: api ${env.TEST_API_URL}${web ? `, web ${env.TEST_WEB_URL}` : ''}${db ? `, db :${db}` : ''}` +
      (receiver ? `, receiver :${receiver}` : ', no receiver (make up.test)'),
  );
} else {
  console.log(`stack from env: api ${env.TEST_API_URL}${env.TEST_WEB_URL ? `, web ${env.TEST_WEB_URL}` : ''}`);
}

// the collector binary for this machine, from `make collector`
const goos = { linux: 'linux', darwin: 'darwin' }[process.platform];
const goarch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
const bin = resolve(here, 'collector/dist', `collector-${goos}-${goarch}`);
if (goos && goarch && existsSync(bin)) env.COLLECTOR_BIN ??= bin;

const run = spawnSync(command[0], command.slice(1), { cwd: here, env, stdio: 'inherit', shell: false });
process.exit(run.status ?? 1);
