import { describe, expect, it } from 'vitest';
import { invoiceLinesFor, Plan, planKind, price } from '../src';
import { monthOf, monthRange } from '../src';

const basic: Plan = {
  tier: 'BASIC',
  baseFee: '29.00',
  includedUnits: 1000,
  overageRate: '0.0080',
  includedTokens: 1_000_000,
  tokenOveragePerMillion: '12.0000',
};

describe('price', () => {
  it('charges the base fee and token overage per million', () => {
    expect(price(basic, { units: 0, tokens: 1_420_000 }).totalAmount).toBe(34.04);
  });

  it('rounds each overage to cents once', () => {
    const result = price(basic, { units: 1000.5, tokens: 0 });
    expect(result.unitOverageFee).toBe(0);
    expect(price(basic, { units: 1062.5, tokens: 0 }).unitOverageFee).toBe(0.5);
  });

  it('keeps the total equal to the sum of the invoice lines', () => {
    const lines = invoiceLinesFor(basic, { units: 1234.56, tokens: 3_333_333 });
    const total = lines.pop()!;
    const sum = lines.reduce((s, l) => s + Math.round(l.amount * 100), 0);
    expect(Math.round(total.amount * 100)).toBe(sum);
  });
});

describe('planKind', () => {
  const zero = { includedUnits: 0, includedTokens: 0, tokenOveragePerMillion: 0 };
  it.each([
    [{ ...zero, baseFee: 149, overageRate: 0 }, 'monthly'],
    [{ ...zero, baseFee: 0, overageRate: 0.25 }, 'usage'],
    [{ ...zero, baseFee: 49, overageRate: 0.25 }, 'both'],
  ] as const)('%o is %s', (plan, kind) => {
    expect(planKind(plan)).toBe(kind);
  });
});

describe('months', () => {
  it('spans a UTC month, December into January', () => {
    const { start, end } = monthRange('2026-12');
    expect([start.toISOString(), end.toISOString()]).toEqual([
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    ]);
    expect(monthOf('2026-11-30T23:59:59.999Z')).toBe('2026-11');
  });

  it('refuses what is not a month', () => {
    expect(() => monthRange('2026-13')).toThrow();
    expect(() => monthRange('nov')).toThrow();
  });
});
