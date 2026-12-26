import { describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';
import { founderWith } from './setup';

/** An agent with one offered plan, $149 a month, and someone already on it. */
const founder = () => founderWith({ baseFee: 149, kind: 'voice' });

const create = (agentId: string, extra: object) =>
  call('POST', '/admin/customers', admin, { name: unique('customer'), agentId, ...extra });

const plansOf = async (agentId: string) => (await call('GET', `/admin/agents/${agentId}/plans`, admin)).data;

describe('a customer created with what they pay', () => {
  it('joins the offered plan that says the same', async () => {
    const f = await founder();
    const made = await create(f.agentId, { pay: { how: 'month', monthly: 149 } });
    expect(made.status).toBe(201);
    expect(made.data.plan).toBe('BASIC');
    expect(await plansOf(f.agentId)).toHaveLength(1);
  });

  it.each([
    [{ how: 'month', monthly: 79.5 }, { baseFee: 79.5, includedUnits: 0, overageRate: 0 }],
    [{ how: 'go', rate: 0.4 }, { baseFee: 0, includedUnits: 0, overageRate: 0.4 }],
    [{ how: 'both', monthly: 49, included: 500, rate: 0.25 }, { baseFee: 49, includedUnits: 500, overageRate: 0.25 }],
  ])('otherwise gets a price of their own: %o', async (pay, figures) => {
    const f = await founder();
    const made = await create(f.agentId, { pay });
    expect(made.status).toBe(201);
    expect(made.data.plan).toMatch(/^OWN-/);
    expect((await plansOf(f.agentId)).find((p: { tier: string }) => p.tier === made.data.plan)).toMatchObject(figures);
  });

  it("never offers one customer's own price to another", async () => {
    const f = await founder();
    await create(f.agentId, { pay: { how: 'month', monthly: 999 } });
    // $25 of cost against $149 is fine; push the offered-plan customer into a loss
    const sent = await call('POST', '/usage', f.key, {
      event_id: unique('ev'),
      eventType: 'COMPUTE',
      units: 1,
      cost_lines: [{ item: 'model', units: 1, amount: 200 }],
    });
    expect(sent.status).toBe(201);
    const month = new Date().toISOString().slice(0, 7);
    const need = (await call('GET', `/admin/needs?month=${month}`, admin)).data.needs.find(
      (n: { customerId: string }) => n.customerId === f.customerId,
    );
    expect(need.suggestedPlan).toBeNull();
    // a loss left behind would head Needs you, above the seeded story the browser tests read
    expect((await call('DELETE', `/usage/${f.customerId}`, admin)).status).toBe(200);
  });

  it.each([
    [{ pay: { how: 'month' } }],
    [{ pay: { how: 'month', monthly: -1 } }],
    [{ pay: { how: 'month', monthly: 'lots' } }],
    [{ pay: { how: 'go', rate: 0 } }],
    [{ pay: { how: 'both', monthly: 49, rate: 0.25 } }],
    [{ pay: { how: 'month', monthly: 10 }, plan: 'BASIC' }],
    [{}],
  ])('refuses %o and creates nobody', async (extra) => {
    const f = await founder();
    const name = unique('refused');
    expect((await create(f.agentId, { ...extra, name })).status).toBe(422);
    // by name: other files add customers while this one runs
    const names = (await call('GET', '/admin/customers', admin)).data.map((c: { name: string }) => c.name);
    expect(names).not.toContain(name);
  });
});
