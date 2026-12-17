import { describe, expect, it } from 'vitest';
import { estimate } from '../src/estimate';

const voice = [
  { name: 'Phone minutes', rate: 0.013, per: 'unit' as const },
  { name: 'Speech to text', rate: 0.0077, per: 'unit' as const },
  { name: 'Model', rate: 0.045, per: 'unit' as const },
  { name: 'Text to speech', rate: 0.05, per: 'unit' as const },
];
const base = { customers: 40, price: 149, included: 500, rate: 0.4, usage: 700, costs: voice };

describe('estimate', () => {
  it('monthly: keep is price minus cost, and the loss starts where cost passes the price', () => {
    const e = estimate({ ...base, how: 'month' });
    expect(e.make).toBe(5960);
    expect(e.cost).toBeCloseTo(40 * 700 * 0.1157, 6);
    expect(Math.round(e.keep)).toBe(2720);
    expect(e.loss).toHaveLength(1);
    expect(e.loss[0].from).toBeCloseTo(149 / 0.1157, 6);
    expect(e.loss[0].to).toBe(Infinity);
  });

  it('as they go: a rate under the unit cost loses on every unit', () => {
    const e = estimate({ ...base, how: 'go', rate: 0.1 });
    expect(e.bill).toBeCloseTo(70, 9);
    expect(e.loss).toEqual([{ from: 0, to: Infinity }]);
  });

  it('as they go: fixed costs make a quiet customer lose money until usage covers them', () => {
    const e = estimate({
      ...base,
      how: 'go',
      rate: 0.1,
      costs: [
        { name: 'Model', rate: 0.021, per: 'unit' },
        { name: 'Hosting', rate: 4, per: 'month' },
      ],
    });
    expect(e.fixed).toBe(4);
    expect(e.loss[0].from).toBe(0);
    expect(e.loss[0].to).toBeCloseTo(4 / 0.079, 9);
  });

  it('both: never loses when the monthly part covers what is included and extra units pay for themselves', () => {
    const e = estimate({ ...base, how: 'both', price: 149, included: 500, rate: 0.25 });
    expect(e.bill).toBeCloseTo(149 + 200 * 0.25, 9);
    expect(e.loss).toEqual([]);
  });

  it('both: a stretch that closes once extra units catch up', () => {
    const e = estimate({ ...base, how: 'both', price: 49, included: 500, rate: 0.25 });
    expect(e.loss[0].from).toBeCloseTo(49 / 0.1157, 6);
    expect(e.loss[0].to).toBeCloseTo(500 + (0.1157 * 500 - 49) / (0.25 - 0.1157), 6);
  });

  it('no customers: nothing made, nothing spent', () => {
    const e = estimate({ ...base, customers: 0, how: 'month' });
    expect([e.make, e.cost, e.keep]).toEqual([0, 0, 0]);
  });
});
