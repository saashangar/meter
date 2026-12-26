import { describe, expect, it } from 'vitest';
import { ratesFromMix, type CostMix } from '../src/cost-mix';

const now = new Date('2026-06-15T00:00:00Z');
const prices = [
  { item: 'model', unitPrice: '0.10', effectiveFrom: '2026-01-01T00:00:00Z' },
  { item: 'model', unitPrice: '0.05', effectiveFrom: '2026-06-01T00:00:00Z' },
  { item: 'model', unitPrice: '9', effectiveFrom: '2026-07-01T00:00:00Z' },
  { item: 'reread', unitPrice: '22', effectiveFrom: '2026-01-01T00:00:00Z' },
];
const mix: CostMix = {
  units: 100,
  customers: 2,
  lines: [
    { item: 'model', kind: 'running', quantity: 200, amount: 0 },
    { item: 'telephony', kind: 'running', quantity: 0, amount: 3 },
    { item: 'reread', kind: 'setup', quantity: 2, amount: 0 },
  ],
};

describe('rates from what an agent consumed', () => {
  it("uses today's price, per unit for running and per customer for setup", () => {
    expect(ratesFromMix(mix, prices, now)).toEqual([
      { name: 'model', rate: 0.1, per: 'unit' },
      { name: 'telephony', rate: 0.03, per: 'unit' },
      { name: 'reread', rate: 22, per: 'month' },
    ]);
  });

  it('says nothing rather than guess', () => {
    expect(ratesFromMix(mix, [], now)).toBeNull();
    expect(ratesFromMix({ units: 0, customers: 0, lines: [] }, prices, now)).toBeNull();
  });
});
