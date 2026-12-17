import { describe, expect, it } from 'vitest';
import { lineCost, priceAt, rollup } from '../src/cost';
import { DEMO_AGENTS, DEMO_CUSTOMERS, demoEvents, demoPriceRows } from '../src/demo';
import { monthMargins } from '../src/margins';
import { monthOf, monthRange } from '../src/period';
import { price } from '../src/plan';

// The landing page tells Doug's story with these numbers. If the fixture
// moves, this fails before the page starts lying.
const now = new Date('2026-12-17T14:00:00Z');

function margins(month: string) {
  const prices = demoPriceRows(now);
  const { start, end } = monthRange(month);
  const events = demoEvents(now).filter((e) => new Date(e.timestamp) >= start && new Date(e.timestamp) < end);
  const usage = new Map<string, { units: string; tokens: string }>();
  const costs = new Map<string, { setup: number; running: number }>();
  for (const e of events) {
    const u = usage.get(e.customer) ?? { units: '0', tokens: '0' };
    usage.set(e.customer, { units: String(Math.round((Number(u.units) + (e.units ?? 0)) * 100) / 100), tokens: '0' });
    const lines = e.cost_lines.map((l) => ({ kind: l.kind ?? 'running', amount: lineCost(l.units, priceAt(prices, l.item, e.timestamp)!.unitPrice) }));
    const r = rollup(lines);
    const c = costs.get(e.customer) ?? { setup: 0, running: 0 };
    costs.set(e.customer, { setup: rollup([{ kind: 'setup', amount: c.setup }, { kind: 'setup', amount: r.setup }]).total, running: rollup([{ kind: 'running', amount: c.running }, { kind: 'running', amount: r.running }]).total });
  }
  const people = DEMO_CUSTOMERS.map((c) => {
    const agent = DEMO_AGENTS.find((a) => a.slug === c.agent)!;
    const plan = agent.plans.find((p) => p.tier === c.tier)!;
    return { customerId: c.slug, customerName: c.name, agentId: agent.slug, agentName: agent.name, plan: { ...plan, includedTokens: 0, tokenOveragePerMillion: 0 } };
  });
  return monthMargins({ month, end, people, usage, costs, agents: DEMO_AGENTS.map((a) => ({ agentId: a.slug, agentName: a.name, kind: a.kind })) });
}

describe('demo fixture', () => {
  const m = margins(monthOf(now));
  const doug = m.customers.find((c) => c.customerId === 'doug')!;

  it("tells Doug's story: 312 calls, 41 booked, $149 against $190", () => {
    const calls = demoEvents(now).filter((e) => e.customer === 'doug' && e.timestamp.startsWith('2026-12'));
    expect(calls).toHaveLength(312);
    expect(calls.filter((e) => e.outcome === 'booked')).toHaveLength(41);
    expect(doug.charged).toBe(149);
    expect(doug.cost).toBeCloseTo(190, 2);
    expect(doug.loss).toBeCloseTo(41, 2);
  });

  it('puts Doug on top of the losers', () => {
    expect(m.losing[0].customerId).toBe('doug');
    expect(m.losing.map((l) => l.customerId)).toEqual(['doug', 'koval']);
  });

  it('costs a 4.2 minute call at $0.61 on this month’s prices', () => {
    const prices = demoPriceRows(now);
    const at = now.toISOString();
    const perMinute = ['telephony', 'speech_to_text', 'voice_model', 'text_to_speech'].map((i) => lineCost(4.2, priceAt(prices, i, at)!.unitPrice));
    expect(rollup(perMinute.map((amount) => ({ kind: 'running' as const, amount }))).total).toBeCloseTo(0.61, 2);
  });

  it('prices last month at last month’s prices, so past numbers stay put', () => {
    const last = margins('2026-11').customers.find((c) => c.customerId === 'doug')!;
    expect(last.cost).toBeCloseTo(1150 * 0.1612, 6);
  });

  it('keeps every event inside its month and before now', () => {
    for (const e of demoEvents(now)) expect(new Date(e.timestamp).getTime()).toBeLessThan(now.getTime());
    const early = new Date('2026-12-01T00:10:00Z');
    for (const e of demoEvents(early)) expect(new Date(e.timestamp).getTime()).toBeLessThan(early.getTime());
  });

  it('uses only priced items and known plans', () => {
    const prices = demoPriceRows(now);
    for (const e of demoEvents(now)) for (const l of e.cost_lines) expect(priceAt(prices, l.item, e.timestamp)).toBeDefined();
    for (const c of DEMO_CUSTOMERS) expect(DEMO_AGENTS.find((a) => a.slug === c.agent)!.plans.some((p) => p.tier === c.tier)).toBe(true);
    expect(price({ baseFee: '49', includedUnits: 500, overageRate: '0.25', includedTokens: 0, tokenOveragePerMillion: 0 }, { units: '1304.05', tokens: '0' }).totalAmount).toBe(250.01);
  });
});
