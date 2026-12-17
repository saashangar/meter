import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, unique } from '../api/client';
import { founderWith } from '../api/setup';

// The collector against a real stack. The API is stopped part-way through a
// stream, and the collector is killed with SIGKILL part-way through a flush;
// every event must still be counted once. Run with `pnpm test:collector`,
// which builds nothing: `make collector` first.

function required(name: string, hint: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}: ${hint}`);
  return value;
}
const BIN = required('COLLECTOR_BIN', 'the collector binary for this machine, from `make collector`');
const STACK = required('TEST_STACK', 'the compose project whose api the test stops and starts');
const API = required('TEST_API_URL', 'run through `pnpm test:collector`');
const ROOT = new URL('../..', import.meta.url).pathname;

const compose = (...args: string[]) => promisify(execFile)('docker', ['compose', '-p', STACK, ...args], { cwd: ROOT });

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });
}

const until = async (what: string, ok: () => Promise<boolean>, ms = 60_000) => {
  const end = Date.now() + ms;
  while (!(await ok().catch(() => false))) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
};

let collector: ChildProcess | null = null;
let base = '';
let dataDir = '';
let key: Record<string, string> = {};
let env: Record<string, string> = {};
let logs = '';

function start() {
  collector = spawn(BIN, [], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  collector.stderr!.on('data', (d) => (logs += d));
  return until('the collector', async () => (await fetch(`${base}/healthz`)).ok, 10_000);
}
const stats = async () => (await fetch(`${base}/stats`)).json();
const units = async () => (await call('GET', '/usage/summary', key)).data.totalUnits as number;
const run = unique('run');

/** Posts n events, 50 at a time, and calls during() once part-way. */
async function fire(from: number, n: number, during?: { after: number; then: () => Promise<void> }) {
  const codes: number[] = [];
  for (let i = 0; i < n; i += 50) {
    const batch = Array.from({ length: Math.min(50, n - i) }, (_, j) =>
      fetch(`${base}/events`, {
        method: 'POST',
        body: JSON.stringify({ event_id: `${run}-${from + i + j}`, eventType: 'COMPUTE', units: 1, cost_lines: [{ item: 'model', units: 1, amount: 0.001 }] }),
      }).then((r) => r.status),
    );
    codes.push(...(await Promise.all(batch)));
    if (during && i + 50 >= during.after && i < during.after) await during.then();
  }
  return codes;
}

beforeAll(async () => {
  await until('the api', async () => (await fetch(`${API}/healthcheck`)).ok, 120_000);
  const c = await founderWith({ baseFee: 10 });
  key = c.key;
  dataDir = mkdtempSync(join(tmpdir(), 'meter-collector-'));
  base = `http://127.0.0.1:${await freePort()}`;
  env = {
    METER_URL: API,
    METER_API_KEY: c.key['x-api-key'],
    COLLECTOR_LISTEN: base.slice('http://'.length),
    COLLECTOR_DATA_DIR: dataDir,
    COLLECTOR_QUEUE_MAX: '100000',
    COLLECTOR_BATCH_SIZE: '50',
    COLLECTOR_BATCH_AGE: '200ms',
    COLLECTOR_RETRY_MIN: '100ms',
    COLLECTOR_RETRY_MAX: '1s',
  };
  await start();
});

afterAll(async () => {
  collector?.kill('SIGKILL');
  // whatever happened, leave the api running
  await compose('start', 'api');
});

describe('the collector', () => {
  it('takes 1,000 events while the API goes down and comes back, and every one is counted once', async () => {
    let stoppedAt = -1;
    const codes = await fire(0, 1000, {
      after: 300,
      then: async () => {
        // mid-stream: some sent, more queued, more still coming
        await until('the first sends', async () => (await stats()).sent >= 100, 10_000);
        stoppedAt = (await stats()).sent;
        // a crash, not a shutdown: SIGKILL, mid-stream
        await compose('kill', 'api');
      },
    });
    // the app never noticed: every event was taken at once
    expect(new Set(codes)).toEqual(new Set([202]));
    expect(stoppedAt).toBeGreaterThan(0);

    // Meter is down: the collector falls behind, and says why
    await new Promise((r) => setTimeout(r, 1500));
    const behind = await stats();
    expect(behind.queued).toBeGreaterThan(0);
    expect(behind.sent).toBeLessThan(1000);
    expect(behind.last_error).toBeTruthy();

    await compose('start', 'api');
    await until('the api', async () => (await fetch(`${API}/healthcheck`)).ok, 120_000);
    await until('the queue to drain', async () => (await stats()).queued === 0, 60_000);
    expect(await units()).toBe(1000);
    const after = await stats();
    expect(after).toMatchObject({ received: 1000, dropped: 0, dead_lettered: 0 });
    console.log('api down and back:', JSON.stringify({ stoppedAfterSent: stoppedAt, whileDown: behind, after }));
  });

  it('loses and doubles nothing when killed with SIGKILL mid-flush', async () => {
    // the next 1,000; part-way through sending them, the collector dies
    const codes = await fire(1000, 1000);
    expect(new Set(codes)).toEqual(new Set([202]));
    await until('a flush in progress', async () => (await stats()).sent > 1200);
    collector!.kill('SIGKILL');
    await new Promise((r) => collector!.once('exit', r));
    const sentBefore = await units();
    expect(sentBefore).toBeLessThan(2000);

    await start();
    const restarted = await stats();
    expect(restarted.queued).toBeGreaterThan(0);
    await until('the queue to drain', async () => (await stats()).queued === 0, 60_000);
    expect(await units()).toBe(2000);
    const after = await stats();
    console.log('killed mid-flush:', JSON.stringify({ countedAtKill: sentBefore, queuedOnRestart: restarted.queued, after }));
  });

  it('puts what Meter refuses in the dead letter, with the reason, and does not retry it', async () => {
    const res = await fetch(`${base}/events`, { method: 'POST', body: JSON.stringify({ event_id: `${run}-bad`, eventType: 'PHONE_CALL', units: 1 }) });
    expect(res.status).toBe(202);
    await until('the dead letter', async () => (await stats()).dead_lettered === 1, 10_000);
    const lines = readFileSync(join(dataDir, 'dead-letter.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ status: 422, event: { event_id: `${run}-bad` } });
    expect(lines[0].reason).toContain('eventType must be one of the following values: API_CALL');
    expect((await stats()).queued).toBe(0);
    expect(await units()).toBe(2000);
  });

  it('flushes and exits cleanly on SIGTERM, and never logs the key', async () => {
    await fire(3000, 20);
    collector!.kill('SIGTERM');
    const code = await new Promise((r) => collector!.once('exit', r));
    expect(code).toBe(0);
    expect(await units()).toBe(2020);
    expect(logs).toContain('shutting down');
    expect(logs).not.toContain(env.METER_API_KEY);
  });
});
