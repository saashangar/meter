import { beforeAll, describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';

// Makes its own agent, customer and events, so it passes on an empty database.
// It writes: run it against a database you can throw away.

const item = unique('mix_item');
let agentId = '';

beforeAll(async () => {
  const agent = await call('POST', '/admin/agents', admin, { slug: unique('mix'), name: 'Mix', kind: 'voice' });
  expect(agent.status).toBe(201);
  agentId = agent.data.id;
  const customer = await call('POST', '/admin/customers', admin, {
    name: unique('customer'),
    agentId,
    pay: { how: 'month', monthly: 149 },
  });
  expect(customer.status).toBe(201);
  for (const [event_id, units, amount] of [['one', 2, 0.01], ['two', 3, 0.02]] as const) {
    const sent = await call('POST', '/usage', { 'x-api-key': customer.data.apiKey }, {
      event_id,
      eventType: 'API_CALL',
      units,
      cost_lines: [{ item, amount }],
    });
    expect(sent.status).toBe(201);
  }
});

describe('what agents consume', () => {
  it('lists every item a cost line has named, once each', async () => {
    const { status, data } = await call('GET', '/admin/cost-items', admin);
    expect(status).toBe(200);
    const items = data.map((i: { item: string }) => i.item);
    expect(items.filter((i: string) => i === item)).toHaveLength(1);
    expect(new Set(items).size).toBe(items.length);
  });

  it("sums an agent's recent use by item", async () => {
    const { status, data } = await call('GET', `/admin/agents/${agentId}/cost-mix`, admin);
    expect(status).toBe(200);
    expect(data).toMatchObject({ units: 5, customers: 1 });
    // sent as amounts, with no price: the money is summed, not a quantity
    expect(data.lines).toEqual([{ item, kind: 'running', quantity: 0, amount: expect.closeTo(0.03, 6) }]);
  });

  it('asks for the admin key', async () => {
    expect((await call('GET', '/admin/cost-items')).status).toBe(401);
    expect((await call('GET', `/admin/agents/${agentId}/cost-mix`)).status).toBe(401);
  });
});
