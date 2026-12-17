import { DEMO_CUSTOMERS } from 'meter-core';
import { describe, expect, it } from 'vitest';
import { browserSource } from '../../dashboard/src/data/browser';
import { admin, call } from './client';

// The demo at /demo/ and the seeded backend start from the same fixture and
// run the same core math, so they must show the same money for every demo
// customer. Other tests add their own customers to the backend; only the
// demo's are compared.

const month = new Date().toISOString().slice(0, 7);
const names = new Set(DEMO_CUSTOMERS.map((c) => c.name));
const pick = (rows: { customerName: string; charged: number; cost: number; keep: number; losing: boolean }[]) =>
  Object.fromEntries(
    rows.filter((r) => names.has(r.customerName)).map((r) => [r.customerName, { charged: r.charged, cost: r.cost, keep: r.keep, losing: r.losing }]),
  );

describe('demo parity', () => {
  it('the browser store and the API give every demo customer the same margins', async () => {
    const api = await call('GET', `/admin/margins?month=${month}`, admin);
    expect(api.status).toBe(200);
    const browser = await browserSource(null).margins(month);
    const fromApi = pick(api.data.customers);
    expect(Object.keys(fromApi).sort()).toEqual([...names].sort());
    expect(pick(browser.customers)).toEqual(fromApi);
    const doug = fromApi["Doug's Dental"];
    expect(doug).toMatchObject({ charged: 149, losing: true });
    expect(doug.cost).toBeCloseTo(190, 2);
    expect(doug.keep).toBeCloseTo(-41, 2);
  });

  it('suggests the same plan for the same losing customer', async () => {
    const api = await call('GET', `/admin/needs?month=${month}`, admin);
    const browser = await browserSource(null).needs(month);
    const doug = (needs: { customerName: string; suggestedPlan?: { tier: string; charged: number } | null }[]) =>
      needs.find((n) => n.customerName === "Doug's Dental")!.suggestedPlan;
    expect(doug(browser.needs)).toMatchObject({ tier: 'PLUS', charged: 249 });
    // plan ids differ (database rows against fixture keys); the plan and its price must not
    const { tier, charged } = doug(browser.needs)!;
    expect(doug(api.data.needs)).toMatchObject({ tier, charged });
  });
});
