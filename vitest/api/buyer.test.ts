import { describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';
import { founderWith, newCustomerOf } from './setup';

// The buyer's page: a link per customer, no login, and never a cost.

// Any key in the buyer's JSON that names money the founder spends, what the
// founder keeps, or who supplies the agent.
const FORBIDDEN = /cost|margin|keep|loss|losing|provider|price|item|amount_?cost|setup|trace|token|charged|overage|rate|model/i;

function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  return out;
}

const raw = async (token: string | null) => {
  const res = await fetch(`${process.env.TEST_API_URL}/buyer`, { headers: token ? { 'x-buyer-token': token } : {} });
  return { status: res.status, text: await res.text() };
};

/** A customer whose month has work, setup work and costs in it. */
async function busyCustomer() {
  const c = await founderWith({ baseFee: 49, includedUnits: 100, overageRate: 0.5 });
  const send = (body: object) => call('POST', '/usage', c.key, { event_id: unique('ev'), eventType: 'COMPUTE', units: 1, ...body });
  for (const outcome of ['booked', 'booked', 'resolved', 'failed'])
    expect((await send({ outcome, duration_ms: 90_000, trace_id: 'tr_secret', cost_lines: [{ item: 'gpt-premium', units: 1, amount: 7.77 }] })).status).toBe(201);
  // setup work is the founder's, never the buyer's
  expect((await send({ cost_lines: [{ item: 'site-crawler', units: 1, amount: 3.33, kind: 'setup' }] })).status).toBe(201);
  return c;
}

describe('buyer link', () => {
  it('shows the month to anyone with the link, with no cost, margin or provider anywhere', async () => {
    const c = await busyCustomer();
    const issued = await call('POST', `/admin/customers/${c.customerId}/buyer-link`, admin);
    expect(issued.status).toBe(201);
    expect(issued.data).toMatchObject({ customerId: c.customerId, live: true });
    const token = issued.data.token as string;
    expect(token.length).toBeGreaterThanOrEqual(32);

    const { status, text } = await raw(token);
    expect(status).toBe(200);
    const body = JSON.parse(text);
    // the raw JSON, every key at every depth
    const bad = keysOf(body).filter((k) => FORBIDDEN.test(k));
    expect(bad).toEqual([]);
    // and no value that came from the cost side
    for (const leak of ['7.77', '3.33', 'gpt-premium', 'site-crawler', 'tr_secret']) expect(text).not.toContain(leak);

    expect(body.data).toMatchObject({ handled: 4, booked: 2, resolved: 1, failed: 1, agentKind: 'voice' });
    expect(body.data.bill).toMatchObject({ amount: 49, planName: 'BASIC', includedUnits: 100, usedUnits: 4 });
    expect(body.data.recent).toHaveLength(4);
    expect(Object.keys(body.data.recent[0]).sort()).toEqual(['at', 'durationMs', 'outcome']);
    expect(body.data.recentBooked).toHaveLength(2);
  });

  it("never shows another customer's data", async () => {
    const a = await busyCustomer();
    const b = await newCustomerOf(a.agentId, 'BASIC');
    const nameOfA = (await call('GET', `/admin/customers/${a.customerId}/buyer-view`, admin)).data.customerName;
    const tokenB = (await call('POST', `/admin/customers/${b.customerId}/buyer-link`, admin)).data.token;
    const { text } = await raw(tokenB);
    expect(text).not.toContain(nameOfA);
    expect(text).not.toContain(a.customerId);
    expect(JSON.parse(text).data).toMatchObject({ handled: 0, booked: 0 });
  });

  it('stops working the moment it is revoked or replaced', async () => {
    const c = await busyCustomer();
    const first = (await call('POST', `/admin/customers/${c.customerId}/buyer-link`, admin)).data.token;
    expect((await raw(first)).status).toBe(200);

    const second = (await call('POST', `/admin/customers/${c.customerId}/buyer-link`, admin)).data.token;
    expect(second).not.toBe(first);
    expect((await raw(first)).status).toBe(401);
    expect((await raw(second)).status).toBe(200);

    const revoked = await call('DELETE', `/admin/customers/${c.customerId}/buyer-link`, admin);
    expect(revoked.data).toMatchObject({ live: false });
    expect((await raw(second)).status).toBe(401);
    expect((await call('GET', `/admin/customers/${c.customerId}/buyer-link`, admin)).data).toMatchObject({ live: false });
  });

  it('refuses no token, a made-up token, and an admin or customer key in its place', async () => {
    const c = await founderWith({ baseFee: 10 });
    expect((await raw(null)).status).toBe(401);
    expect((await raw('x'.repeat(32))).status).toBe(401);
    expect((await call('GET', '/buyer', admin)).status).toBe(401);
    expect((await call('GET', '/buyer', c.key)).status).toBe(401);
  });

  it('keeps only a fingerprint: the token is shown once, never read back', async () => {
    const c = await founderWith({ baseFee: 10 });
    await call('POST', `/admin/customers/${c.customerId}/buyer-link`, admin);
    const link = await call('GET', `/admin/customers/${c.customerId}/buyer-link`, admin);
    expect(link.data).toMatchObject({ live: true });
    expect(link.data.token).toBeUndefined();
  });

  it("shows the founder the same page the buyer gets, and only to the founder", async () => {
    const c = await busyCustomer();
    const token = (await call('POST', `/admin/customers/${c.customerId}/buyer-link`, admin)).data.token;
    const preview = await call('GET', `/admin/customers/${c.customerId}/buyer-view`, admin);
    expect(preview.data).toEqual(JSON.parse((await raw(token)).text).data);
    expect((await call('GET', `/admin/customers/${c.customerId}/buyer-view`, c.key)).status).toBe(401);
  });
});
