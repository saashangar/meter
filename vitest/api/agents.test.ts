import { describe, expect, it } from 'vitest';
import { admin, call, unique } from './client';
import { founderWith, newCustomerOf } from './setup';

describe('agents', () => {
  it('lets two agents each have a plan with the same tier name and different prices', async () => {
    const molly = await founderWith({ tier: 'PRO', baseFee: 149 });
    const chatty = await founderWith({ tier: 'PRO', baseFee: 99 });

    const mollyBill = (await call('GET', '/usage/summary', molly.key)).data;
    const chattyBill = (await call('GET', '/usage/summary', chatty.key)).data;
    expect([mollyBill.currentBillingPlan, mollyBill.totalAmount]).toEqual(['PRO', 149]);
    expect([chattyBill.currentBillingPlan, chattyBill.totalAmount]).toEqual(['PRO', 99]);
  });

  it("keeps one agent's customer key out of another agent's customers", async () => {
    const molly = await founderWith({ baseFee: 10 });
    const chatty = await founderWith({ baseFee: 10 });
    const event = await call('POST', '/usage', chatty.key, { event_id: 'shared-id', eventType: 'API_CALL', units: 1 });
    // the same event_id under another agent's customer is a new event, not a read of chatty's
    const other = await call('POST', '/usage', molly.key, { event_id: 'shared-id', eventType: 'API_CALL', units: 7 });
    expect([event.status, other.status]).toEqual([201, 201]);
    expect(other.data.id).not.toBe(event.data.id);
    expect((await call('GET', '/usage', molly.key)).data.map((e: { units: number }) => e.units)).toEqual([7]);
    // a customer key is not an admin key: no event detail, no other agents
    expect((await call('GET', `/admin/events/${event.data.id}`, molly.key)).status).toBe(401);
    expect((await call('GET', '/admin/agents', molly.key)).status).toBe(401);
  });

  it('refuses a plan tier the agent does not have', async () => {
    const { agentId } = await founderWith({ tier: 'FLEX', baseFee: 49 });
    await expect(newCustomerOf(agentId, 'BASIC')).rejects.toThrow('customer: 422');
  });

  it('lists agents with their kind, and plans with how they charge', async () => {
    const { agentId } = await founderWith({ tier: 'FLEX', baseFee: 49, includedUnits: 500, overageRate: 0.25 });
    await call('POST', `/admin/agents/${agentId}/plans`, admin, {
      tier: 'GO',
      name: 'Pay as you go',
      baseFee: 0,
      includedUnits: 0,
      overageRate: 0.1,
    });
    const agents = (await call('GET', '/admin/agents', admin)).data;
    expect(agents.find((a: { id: string }) => a.id === agentId)).toMatchObject({ kind: 'voice' });
    const plans = (await call('GET', `/admin/agents/${agentId}/plans`, admin)).data;
    expect(plans.map((p: { tier: string; kind: string }) => [p.tier, p.kind])).toEqual([
      ['GO', 'usage'],
      ['FLEX', 'both'],
    ]);
    const dupe = await call('POST', '/admin/agents', admin, { slug: agents[0].slug, name: 'x', kind: 'other' });
    expect(dupe.status).toBe(409);
    expect((await call('POST', '/admin/agents', admin, { slug: unique('a'), name: 'x', kind: 'robot' })).status).toBe(422);
  });
});
