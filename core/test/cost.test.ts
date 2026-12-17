import { describe, expect, it } from 'vitest';
import { margin, priceAt, rollup } from '../src';

const rows = [
  { id: 'a', item: 'model', unitPrice: '0.040', effectiveFrom: '2026-01-01T00:00:00Z' },
  { id: 'b', item: 'model', unitPrice: '0.045', effectiveFrom: '2026-11-01T00:00:00Z' },
  { id: 'c', item: 'model', unitPrice: '0.050', effectiveFrom: '2026-12-17T00:00:00Z' },
  { id: 'd', item: 'telephony', unitPrice: '0.013', effectiveFrom: '2026-01-01T00:00:00Z' },
];

describe('priceAt', () => {
  it.each([
    ['2026-06-15T00:00:00Z', 'a'],
    ['2026-11-01T00:00:00Z', 'b'],
    ['2026-11-30T23:59:59Z', 'b'],
    ['2026-12-17T00:00:00Z', 'c'],
    ['2027-03-01T00:00:00Z', 'c'],
  ])('at %s the model price is row %s', (at, id) => {
    expect(priceAt(rows, 'model', at)?.id).toBe(id);
  });

  it('has no price before the first row or for an unknown item', () => {
    expect(priceAt(rows, 'model', '2025-12-31T23:59:59Z')).toBeUndefined();
    expect(priceAt(rows, 'speech', '2026-12-01T00:00:00Z')).toBeUndefined();
  });

  it('does not depend on row order', () => {
    const reversed = [...rows].reverse();
    expect(priceAt(reversed, 'model', '2026-11-20T00:00:00Z')?.id).toBe('b');
  });
});

describe('rollup', () => {
  it('turns four lines of one call into one total', () => {
    const call = [
      { kind: 'running', amount: 0.0585 },
      { kind: 'running', amount: '0.03465' },
      { kind: 'running', amount: 0.2025 },
      { kind: 'running', amount: 0.225 },
    ] as const;
    expect(rollup(call)).toEqual({ total: 0.52065, setup: 0, running: 0.52065 });
  });

  it('splits setup from running', () => {
    const lines = [
      { kind: 'setup', amount: 22 },
      { kind: 'running', amount: 0.1 },
      { kind: 'running', amount: 0.2 },
    ] as const;
    expect(rollup(lines)).toEqual({ total: 22.3, setup: 22, running: 0.3 });
  });

  it('is zero for no lines', () => {
    expect(rollup([])).toEqual({ total: 0, setup: 0, running: 0 });
  });
});

describe('margin', () => {
  it('keeps the difference when the customer pays more than they cost', () => {
    expect(margin({ charged: 149, setup: 0, running: 31.2 })).toEqual({
      charged: 149,
      cost: 31.2,
      keep: 117.8,
      losing: false,
      loss: 0,
      setupPaidBack: true,
    });
  });

  it('lists the amount lost when cost passes the plan', () => {
    const result = margin({ charged: 199, setup: 0, running: 612.5 });
    expect([result.losing, result.loss, result.keep]).toEqual([true, 413.5, -413.5]);
  });

  it('knows when running margin has not yet paid back setup', () => {
    expect(margin({ charged: 50, setup: 40, running: 20 }).setupPaidBack).toBe(false);
    expect(margin({ charged: 60, setup: 40, running: 20 }).setupPaidBack).toBe(true);
  });

  it('breaks even without losing', () => {
    expect(margin({ charged: 10, setup: 4, running: 6 })).toMatchObject({
      keep: 0,
      losing: false,
      loss: 0,
    });
  });
});
