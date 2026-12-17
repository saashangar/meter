import { describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';
import { monthOf, newCustomerOf } from './setup';

const month = monthOf(new Date());

/** An agent with a flat plan that loses money on heavy use, and a plan priced by use. */
async function losingCustomer() {
  const agent = await call('POST', '/admin/agents', admin, { slug: unique('agent'), name: 'Test agent', kind: 'coding' });
  const plan = (tier: string, baseFee: number, includedUnits: number, overageRate: number) =>
    call('POST', `/admin/agents/${agent.data.id}/plans`, admin, { tier, name: tier, baseFee, includedUnits, overageRate });
  const flat = await plan('FLAT', 10, 0, 0);
  const metered = await plan('METERED', 5, 1, 4);
  expect([flat.status, metered.status]).toEqual([201, 201]);
  const customer = await newCustomerOf(agent.data.id, 'FLAT');
  // 5 units at $5 of cost each: $25 against a $10 plan
  const sent = await call('POST', '/usage', customer.key, {
    event_id: unique('ev'),
    eventType: 'COMPUTE',
    units: 5,
    outcome: 'failed',
    duration_ms: 61_500,
    trace_id: 'tr_abc123',
    cost_lines: [{ item: 'model', units: 5, amount: 25 }],
  });
  expect(sent.status).toBe(201);
  return { ...customer, agentId: agent.data.id as string, flatId: flat.data.id as string, meteredId: metered.data.id as string };
}

const needOf = async (customerId: string) => {
  const { status, data } = await call('GET', `/admin/needs?month=${month}`, admin);
  expect(status).toBe(200);
  return data.needs.find((n: { customerId: string }) => n.customerId === customerId);
};

describe('admin sign in', () => {
  it('says yes to the admin key and no to anything else', async () => {
    expect((await call('GET', '/admin/whoami', admin)).data).toMatchObject({ admin: true });
    expect((await call('GET', '/admin/whoami', { 'x-admin-key': 'wrong' })).status).toBe(401);
    expect((await call('GET', '/admin/whoami')).status).toBe(401);
  });
});

describe('needs you', () => {
  it('lists a losing customer with a plan that would cover them', async () => {
    const c = await losingCustomer();
    const need = await needOf(c.customerId);
    expect(need).toMatchObject({ charged: 10, cost: 25, loss: 15, agentKind: 'coding', dismissalId: null, nextPlan: null });
    // metered: $5 + 4 extra units at $4 = $21, the only plan charging more
    expect(need.suggestedPlan).toMatchObject({ id: c.meteredId, tier: 'METERED', charged: 21 });
  });

  it('leaves a customer for now in one click, once, and undoes it', async () => {
    const c = await losingCustomer();
    const first = await call('POST', '/admin/needs/dismissals', admin, { customerId: c.customerId, month });
    expect(first.status).toBe(201);
    const again = await call('POST', '/admin/needs/dismissals', admin, { customerId: c.customerId, month });
    expect(again.data.id).toBe(first.data.id);
    expect((await needOf(c.customerId)).dismissalId).toBe(first.data.id);

    const undone = await call('DELETE', `/admin/needs/dismissals/${first.data.id}`, admin);
    expect(undone.data).toEqual({ id: first.data.id, deleted: true });
    expect((await needOf(c.customerId)).dismissalId).toBeNull();
    expect((await call('DELETE', `/admin/needs/dismissals/${first.data.id}`, admin)).data.deleted).toBe(false);
  });

  it('refuses a customer that does not exist, and a bad month', async () => {
    const missing = await call('POST', '/admin/needs/dismissals', admin, { customerId: '00000000-0000-4000-8000-000000000000', month });
    expect(missing.status).toBe(404);
    const bad = await call('POST', '/admin/needs/dismissals', admin, { customerId: '00000000-0000-4000-8000-000000000000', month: '2026-13' });
    expect(bad.status).toBe(422);
  });
});

describe('plan change', () => {
  it('waits for the next period, leaves this one alone, and undoes', async () => {
    const c = await losingCustomer();
    const moved = await call('POST', `/admin/customers/${c.customerId}/plan-change`, admin, { planId: c.meteredId });
    expect(moved.status).toBe(201);
    expect(moved.data).toMatchObject({ currentPlan: { id: c.flatId }, nextPlan: { id: c.meteredId, tier: 'METERED' } });
    expect(new Date(moved.data.startsAt).getTime()).toBeGreaterThan(Date.now());
    // this month is still charged on the old plan
    expect(await needOf(c.customerId)).toMatchObject({ charged: 10, nextPlan: { id: c.meteredId } });

    const cancelled = await call('DELETE', `/admin/customers/${c.customerId}/plan-change`, admin);
    expect(cancelled.data.nextPlan).toBeNull();
    expect((await needOf(c.customerId)).nextPlan).toBeNull();
  });

  it("refuses another agent's plan and the plan they are already on", async () => {
    const a = await losingCustomer();
    const b = await losingCustomer();
    const other = await call('POST', `/admin/customers/${a.customerId}/plan-change`, admin, { planId: b.meteredId });
    expect(other.status).toBe(422);
    const same = await call('POST', `/admin/customers/${a.customerId}/plan-change`, admin, { planId: a.flatId });
    expect(same.status).toBe(422);
  });

  it('takes effect when the period closes', async () => {
    const c = await losingCustomer();
    await call('POST', `/admin/customers/${c.customerId}/plan-change`, admin, { planId: c.meteredId });
    const closed = await call('POST', `/usage/billing/${c.customerId}`, admin);
    expect(closed.status).toBe(202);
    const after = await call('GET', `/admin/customers/${c.customerId}/plan-change`, admin);
    expect(after.data).toMatchObject({ currentPlan: { id: c.meteredId }, nextPlan: null });
  });
});

describe('customer timeline', () => {
  it("shows the month's events with cost lines, duration and trace id", async () => {
    const c = await losingCustomer();
    const { status, data } = await call('GET', `/admin/customers/${c.customerId}/timeline?month=${month}`, admin);
    expect(status).toBe(200);
    expect(data).toMatchObject({ customerId: c.customerId, charged: 10, cost: 25, losing: true, currentPlan: { tier: 'FLAT' } });
    expect(data.events).toHaveLength(1);
    expect(data.events[0]).toMatchObject({ outcome: 'failed', durationMs: 61_500, traceId: 'tr_abc123', cost: { total: 25 } });
    expect(data.events[0].costLines).toEqual([expect.objectContaining({ item: 'model', amount: 25 })]);
  });

  it('accepts ids only as a trace id, never text', async () => {
    const c = await losingCustomer();
    const sent = await call('POST', '/usage', c.key, {
      event_id: unique('ev'),
      eventType: 'COMPUTE',
      units: 1,
      trace_id: 'the caller said hello',
    });
    expect(sent.status).toBe(422);
  });

  it('is a 404 for a customer that does not exist', async () => {
    const { status } = await call('GET', `/admin/customers/00000000-0000-4000-8000-000000000000/timeline?month=${month}`, admin);
    expect(status).toBe(404);
  });
});

describe('feed', () => {
  it('has the latest events with their cost', async () => {
    const c = await losingCustomer();
    const { status, data } = await call('GET', '/admin/feed?limit=50', admin);
    expect(status).toBe(200);
    expect(data.find((e: { customerId: string }) => e.customerId === c.customerId)).toMatchObject({ cost: 25, outcome: 'failed', agentKind: 'coding' });
    expect((await call('GET', '/admin/feed?limit=0', admin)).status).toBe(422);
  });
});

describe('provider bill', () => {
  it("compares the founder's bill with Meter's cost total for the month", async () => {
    // a month in the past nobody else writes to often; measure before and after
    const old = `19${String(70 + Math.floor(Math.random() * 30))}-0${1 + Math.floor(Math.random() * 9)}`;
    const before = await call('GET', `/admin/provider-bills/${old}`, admin);
    expect(before.status).toBe(200);
    const c = await losingCustomer();
    await call('POST', '/usage', c.key, {
      event_id: unique('ev'),
      eventType: 'COMPUTE',
      timestamp: `${old}-15T12:00:00.000Z`,
      cost_lines: [{ item: 'model', amount: 12.345678 }],
    });
    const after = await call('GET', `/admin/provider-bills/${old}`, admin);
    expect(after.data.meter).toBeCloseTo(before.data.meter + 12.345678, 6);

    const bill = Math.round((after.data.meter + 10) * 100) / 100;
    const entered = await call('PUT', `/admin/provider-bills/${old}`, admin, { amount: bill });
    expect(entered.status).toBe(200);
    expect(entered.data.bill).toBe(bill);
    expect(entered.data.gap).toBeCloseTo(after.data.meter - bill, 6);
    expect(entered.data.match).toBe(Math.abs(entered.data.gap) / bill < 0.01);

    // entering it again replaces it
    const again = await call('PUT', `/admin/provider-bills/${old}`, admin, { amount: after.data.meter > 0 ? Math.round(after.data.meter * 100) / 100 : 1 });
    expect(again.data.gapShare).toBeLessThan(0.01);
  });

  it('refuses a bad month and a bill of nothing', async () => {
    expect((await call('GET', '/admin/provider-bills/2026-13', admin)).status).toBe(422);
    expect((await call('PUT', `/admin/provider-bills/${month}`, admin, { amount: 0 })).status).toBe(422);
    expect((await call('PUT', `/admin/provider-bills/${month}`, admin, { amount: 1.005 })).status).toBe(422);
  });
});
