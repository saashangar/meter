import { describe, expect, it } from 'vitest';
import { admin, call } from './client';

// Reads only: safe to run against a database someone is looking at. It needs
// at least one agent whose customers have sent events, as the seeded demo has.

describe('what agents consume', () => {
  it('lists every item a cost line has named, once each, in order', async () => {
    const { status, data } = await call('GET', '/admin/cost-items', admin);
    expect(status).toBe(200);
    const items = data.map((i: { item: string }) => i.item);
    expect(items.length).toBeGreaterThan(0);
    expect(items).toEqual([...new Set(items)].sort());
  });

  it("sums an agent's recent use by item", async () => {
    const known = (await call('GET', '/admin/cost-items', admin)).data.map((i: { item: string }) => i.item);
    const agents = (await call('GET', '/admin/agents', admin)).data;
    const mixes = [];
    for (const agent of agents) {
      const { status, data } = await call('GET', `/admin/agents/${agent.id}/cost-mix`, admin);
      expect(status).toBe(200);
      mixes.push(data);
    }
    const used = mixes.filter((m) => m.units > 0);
    expect(used.length).toBeGreaterThan(0);
    for (const mix of used) {
      expect(mix.customers).toBeGreaterThan(0);
      for (const line of mix.lines) {
        expect(known).toContain(line.item);
        expect(['setup', 'running']).toContain(line.kind);
        expect(line.quantity + line.amount).toBeGreaterThan(0);
      }
    }
  });

  it('asks for the admin key', async () => {
    expect((await call('GET', '/admin/cost-items')).status).toBe(401);
    expect((await call('GET', '/admin/agents/00000000-0000-0000-0000-000000000000/cost-mix')).status).toBe(401);
  });
});
