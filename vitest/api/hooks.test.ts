import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// the snippet the README gives founders, run as they would run it
import { verifyMeter, WINDOW_SECONDS } from '../../examples/verify-signature.mjs';
import { admin, call, unique } from './client';
import { founderWith, monthOf } from './setup';

// Levers and webhooks against a real API, which calls the receiver: a
// stand-in for the founder's app that records what it gets. It runs in the
// stack (docker compose --profile test up -d) so the API reaches it on its
// own network; see vitest/receiver/receiver.mjs. Levers and the webhook URL
// are one per install, so everything that declares them is in this file.

function required(name: string, hint: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}: ${hint}`);
  return value;
}
const start = 'start the stack with `make up.test`, then run through `pnpm test:api`';
const RECEIVER = required('TEST_RECEIVER_URL', start);
const base = required('TEST_HOOK_BASE', start);
const SECRET = required('TEST_HOOK_SECRET', "the API's HOOK_SECRET");
const month = monthOf(new Date());

interface Got {
  path: string;
  headers: Record<string, string>;
  raw: string;
  at: number;
}
const receiver = (path: string, body?: unknown) =>
  fetch(RECEIVER + path, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
/** What the receiver got since the last reset. */
const received = (): Promise<Got[]> => receiver('/_/got');
const answerWith = (status: number) => receiver('/_/answer', { status });

beforeAll(async () => {
  await receiver('/_/reset', {});
  // the API calls no private host unless told to; the receiver is one
  const trusted = await call('PUT', '/admin/levers', admin, { levers: [{ key: 'model', url: `${base}/probe` }] });
  if (trusted.status !== 200)
    throw new Error(`The API refuses the receiver (${trusted.body?.message}). Start the stack with \`make up.test\`, which sets HOOK_PRIVATE_HOSTS=receiver.`);
});
afterAll(async () => {
  // leave the install as it was: nothing declared, no webhook
  await call('PUT', '/admin/levers', admin, { levers: [] });
  await call('PUT', '/admin/settings', admin, { hook_url: '' });
  await receiver('/_/reset', {});
});
beforeEach(async () => {
  await receiver('/_/reset', {});
});

const declare = (levers: { key: string; url: string }[]) => call('PUT', '/admin/levers', admin, { levers });
const until = async (fn: (got: Got[]) => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!fn(await received())) {
    if (Date.now() > end) throw new Error('timed out waiting for the receiver');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('URLs Meter will not call', () => {
  it.each([
    ['loopback', 'http://127.0.0.1:8080/levers'],
    ['a private network', 'http://10.0.0.7/levers'],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
    ['IPv6 loopback', 'http://[::1]/levers'],
    ['a name that resolves private', 'http://localhost:8080/levers'],
    ['a service name inside the stack', 'http://db:5432/'],
  ])('refuses %s as a lever, and as the webhook', async (_, url) => {
    const lever = await declare([{ key: 'model', url }]);
    expect(lever.status).toBe(422);
    // `db` is the stack's Postgres; outside compose it does not resolve at all
    expect(lever.body.message).toMatch(/private address|does not resolve/);
    const hook = await call('PUT', '/admin/settings', admin, { hook_url: url });
    expect(hook.status).toBe(422);
  });

  it('refuses other schemes and credentials in the URL', async () => {
    expect((await declare([{ key: 'model', url: 'file:///etc/passwd' }])).status).toBe(422);
    expect((await declare([{ key: 'model', url: 'https://user:pw@example.com/' }])).status).toBe(422);
  });

  it('declares nothing when any one URL is refused', async () => {
    expect((await declare([{ key: 'model', url: `${base}/ok` }])).status).toBe(200);
    expect((await declare([{ key: 'model', url: `${base}/ok` }, { key: 'pause', url: 'http://10.0.0.1/' }])).status).toBe(422);
    const { data } = await call('GET', '/admin/levers', admin);
    expect(data.levers.map((l: { key: string }) => l.key)).toEqual(['model']);
  });
});

describe('levers', () => {
  let customerId = '';
  beforeAll(async () => {
    ({ customerId } = await founderWith({ baseFee: 10 }));
    const res = await declare([
      { key: 'model', url: `${base}/model` },
      { key: 'reread', url: `${base}/reread` },
      { key: 'pause', url: `${base}/pause` },
    ]);
    expect(res.status).toBe(200);
  });

  it('lists what was declared, with what asks first', async () => {
    const { data } = await call('GET', '/admin/levers', admin);
    expect(data.levers).toEqual([
      expect.objectContaining({ key: 'model', enabled: true, askFirst: true, values: ['standard', 'cheap'] }),
      expect.objectContaining({ key: 'reread', enabled: true, askFirst: false, values: ['nightly', 'weekly'] }),
      expect.objectContaining({ key: 'pause', enabled: true, askFirst: true, values: ['on', 'paused'] }),
    ]);
    const state = await call('GET', `/admin/customers/${customerId}/levers`, admin);
    expect(state.data.levers).toEqual([
      { key: 'model', value: 'standard' },
      { key: 'reread', value: 'nightly' },
      { key: 'pause', value: 'on' },
    ]);
  });

  it('pulls a lever with a signed request the published snippet verifies', async () => {
    const pulled = await call('POST', `/admin/customers/${customerId}/levers/model`, admin, { to: 'cheap' });
    expect(pulled.status).toBe(200);
    expect(pulled.data).toMatchObject({ lever: 'model', from: 'standard', to: 'cheap', status: 'done' });
    const got = await received();
    expect(got).toHaveLength(1);
    const [req] = got;
    expect(req.path).toBe('/model');
    expect(JSON.parse(req.raw)).toEqual({
      type: 'lever.pull',
      id: pulled.data.id,
      lever: 'model',
      customer_id: customerId,
      customer_name: expect.any(String),
      from: 'standard',
      to: 'cheap',
    });
    const header = req.headers['x-meter-signature'] as string;
    expect(verifyMeter(req.raw, header, SECRET)).toBe(true);

    // tampered: one changed byte in the body
    expect(verifyMeter(req.raw.replace('"cheap"', '"cheaP"'), header, SECRET)).toBe(false);
    // tampered: the timestamp moved forward to look fresh
    const t = Number(/t=(\d+)/.exec(header)![1]);
    expect(verifyMeter(req.raw, header.replace(`t=${t}`, `t=${t + 600}`), SECRET, (t + 600) * 1000)).toBe(false);
    // replayed: the same request, past the window
    expect(verifyMeter(req.raw, header, SECRET, (t + WINDOW_SECONDS + 1) * 1000)).toBe(false);
    // and just inside it, still good
    expect(verifyMeter(req.raw, header, SECRET, (t + WINDOW_SECONDS - 1) * 1000)).toBe(true);
    // the wrong secret
    expect(verifyMeter(req.raw, header, 'not-the-secret')).toBe(false);

    const state = await call('GET', `/admin/customers/${customerId}/levers`, admin);
    expect(state.data.levers[0]).toEqual({ key: 'model', value: 'cheap', pullId: pulled.data.id });
  });

  it('refuses a pull to the value it already has, or one the lever does not take', async () => {
    expect((await call('POST', `/admin/customers/${customerId}/levers/model`, admin, { to: 'cheap' })).status).toBe(409);
    expect((await call('POST', `/admin/customers/${customerId}/levers/model`, admin, { to: 'gpt-9' })).status).toBe(422);
    expect(await received()).toHaveLength(0);
  });

  it('undoes by asking the app to put it back, signed', async () => {
    const state = await call('GET', `/admin/customers/${customerId}/levers`, admin);
    const pullId = state.data.levers[0].pullId;
    const undone = await call('DELETE', `/admin/lever-pulls/${pullId}`, admin);
    expect(undone.status).toBe(200);
    expect(undone.data.status).toBe('undone');
    const got = await received();
    expect(got).toHaveLength(1);
    expect(JSON.parse(got[0].raw)).toMatchObject({ type: 'lever.undo', id: pullId, from: 'cheap', to: 'standard' });
    expect(verifyMeter(got[0].raw, got[0].headers['x-meter-signature'], SECRET)).toBe(true);
    expect((await call('DELETE', `/admin/lever-pulls/${pullId}`, admin)).status).toBe(409);
    const after = await call('GET', `/admin/customers/${customerId}/levers`, admin);
    expect(after.data.levers[0]).toEqual({ key: 'model', value: 'standard' });
  });

  it('keeps the value when the app says no, after retrying a 5xx', async () => {
    await answerWith(503);
    const res = await call('POST', `/admin/customers/${customerId}/levers/pause`, admin, { to: 'paused' });
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/answered 503/);
    expect(await received()).toHaveLength(3);
    const state = await call('GET', `/admin/customers/${customerId}/levers`, admin);
    expect(state.data.levers[2]).toEqual({ key: 'pause', value: 'on' });
    // a 4xx is an answer: no retry
    await receiver('/_/reset', {});
    await answerWith(409);
    expect((await call('POST', `/admin/customers/${customerId}/levers/pause`, admin, { to: 'paused' })).status).toBe(502);
    expect(await received()).toHaveLength(1);
  });

  it('shows pulls and undos in the timeline', async () => {
    const { data } = await call('GET', `/admin/customers/${customerId}/timeline?month=${month}`, admin);
    expect(data.pulls.map((p: { lever: string; status: string }) => `${p.lever}:${p.status}`)).toEqual(
      expect.arrayContaining(['model:undone', 'pause:failed']),
    );
  });

  it('hides a lever switched off, and refuses to pull it', async () => {
    expect((await call('PATCH', '/admin/levers/pause', admin, { enabled: false })).status).toBe(200);
    const state = await call('GET', `/admin/customers/${customerId}/levers`, admin);
    expect(state.data.levers.map((l: { key: string }) => l.key)).toEqual(['model', 'reread']);
    expect((await call('POST', `/admin/customers/${customerId}/levers/pause`, admin, { to: 'paused' })).status).toBe(404);
    expect(await received()).toHaveLength(0);
    await call('PATCH', '/admin/levers/pause', admin, { enabled: true });
  });

  it('is admin only', async () => {
    const c = await founderWith({ baseFee: 10 });
    expect((await call('GET', '/admin/levers', c.key)).status).toBe(401);
    expect((await call('POST', `/admin/customers/${c.customerId}/levers/model`, c.key, { to: 'cheap' })).status).toBe(401);
  });
});

describe('webhook on a change of state', () => {
  it('posts each change, signed, when usage crosses a cap', async () => {
    expect((await call('PUT', '/admin/settings', admin, { hook_url: `${base}/hook` })).status).toBe(200);
    const c = await founderWith({ baseFee: 10 });
    await call('PUT', `/admin/customers/${c.customerId}/cap`, admin, { measure: 'money', limit: 10, go_cheap_at: 0.5, hand_off_at: 1 });
    const spend = (amount: number) =>
      call('POST', '/usage', c.key, {
        event_id: unique('ev'),
        eventType: 'COMPUTE',
        units: 1,
        cost_lines: [{ item: 'model', units: 1, amount }],
      });
    await spend(6);
    await until((got) => got.some((g) => g.raw.includes(c.customerId)));
    await spend(6);
    await until((got) => got.filter((g) => g.raw.includes(c.customerId)).length >= 2);

    const mine = (await received()).filter((g) => g.raw.includes(c.customerId)).map((g) => ({ g, body: JSON.parse(g.raw) }));
    expect(mine.map((m) => `${m.body.from}>${m.body.to}`).sort()).toEqual(['go_cheap>hand_off', 'ok>go_cheap']);
    for (const { g, body } of mine) {
      expect(g.path).toBe('/hook');
      expect(body).toMatchObject({ type: 'customer.state_changed', customer_id: c.customerId });
      expect(verifyMeter(g.raw, g.headers['x-meter-signature'], SECRET)).toBe(true);
    }
  });

  it('tells the founder once a month when a watched customer passes the amount', async () => {
    expect((await call('PUT', '/admin/settings', admin, { hook_url: `${base}/hook` })).status).toBe(200);
    const c = await founderWith({ baseFee: 99, kind: 'chatbot' });
    const watch = await call('PUT', `/admin/customers/${c.customerId}/watch`, admin, { amount: 9 });
    expect(watch.status).toBe(200);
    expect(watch.data).toEqual({ customerId: c.customerId, amount: 9, passedAt: null });
    const spend = (amount: number) =>
      call('POST', '/usage', c.key, { event_id: unique('ev'), eventType: 'API_CALL', units: 1, cost_lines: [{ item: 'model', units: 1, amount }] });
    await spend(5);
    await spend(5);
    await until((got) => got.some((g) => g.raw.includes(c.customerId)));
    await spend(5);
    // give a second webhook the time it would take, then count
    await new Promise((r) => setTimeout(r, 1500));
    const mine = (await received()).filter((g) => g.raw.includes(c.customerId));
    expect(mine).toHaveLength(1);
    const body = JSON.parse(mine[0].raw);
    expect(body).toMatchObject({ type: 'customer.cost_passed', customer_id: c.customerId, month, amount: 9, spent: 10 });
    expect(verifyMeter(mine[0].raw, mine[0].headers['x-meter-signature'], SECRET)).toBe(true);
    expect((await call('GET', `/admin/customers/${c.customerId}/watch`, admin)).data.passedAt).not.toBeNull();
    // Undo: stop watching
    expect((await call('DELETE', `/admin/customers/${c.customerId}/watch`, admin)).data.amount).toBeNull();
  });

  it('is not sent to a private URL even when the change happens', async () => {
    expect((await call('PUT', '/admin/settings', admin, { hook_url: 'http://169.254.169.254/' })).status).toBe(422);
    const { data } = await call('GET', '/admin/settings', admin);
    expect(data.hookUrl).toBe(`${base}/hook`);
  });
});
