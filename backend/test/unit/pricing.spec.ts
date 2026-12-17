import { invoiceLinesFor, Plan, price } from '../../src/modules/usage/pricing';

const plan: Plan = {
  baseFee: '29.00',
  includedUnits: 1000,
  overageRate: '0.0080',
  includedTokens: 1_000_000,
  tokenOveragePerMillion: '12.0000',
};

describe('pricing', () => {
  it('charges only the base fee up to the allowance', () => {
    const result = price(plan, { units: 1000, tokens: 1_000_000 });
    expect(result.overageFee).toBe(0);
    expect(result.totalAmount).toBe(29);
  });

  it('prices token overage per million', () => {
    const result = price(plan, { units: 0, tokens: 1_420_000 });
    expect(result.overageTokens).toBe(420_000);
    expect(result.tokenOverageFee).toBe(5.04);
    expect(result.totalAmount).toBe(34.04);
  });

  it('prices unit overage, including fractional units', () => {
    const result = price(plan, { units: '1500.50', tokens: 0 });
    expect(result.overageUnits).toBe(500.5);
    expect(result.unitOverageFee).toBe(4); // 4.004
  });

  it('rounds half a cent up', () => {
    // 1 unit over at 0.005 is exactly half a cent
    const result = price(
      { ...plan, overageRate: '0.0050' },
      { units: 1001, tokens: 0 },
    );
    expect(result.unitOverageFee).toBe(0.01);
  });

  it('stays exact for very large token counts', () => {
    const result = price(plan, { units: 0, tokens: '1000001000000' });
    expect(result.tokenOverageFee).toBe(12_000_000);
  });

  it('writes invoice lines that add up to the total', () => {
    const lines = invoiceLinesFor(plan, { units: 1234.56, tokens: 7_654_321 });
    const total = lines.find((line) => line.kind === 'TOTAL')!.amount;
    const sum = lines
      .filter((line) => line.kind !== 'TOTAL')
      .reduce((cents, line) => cents + Math.round(line.amount * 100), 0);
    expect(sum).toBe(Math.round(total * 100));
  });

  it('labels lines for people and drops empty ones', () => {
    const lines = invoiceLinesFor(
      { ...plan, tier: 'BASIC' },
      { units: 1500.5, tokens: 0 },
    );
    expect(lines.map((line) => line.description)).toEqual([
      'Basic plan · base fee',
      'Units included · 1,000',
      'Unit overage · 500.5 at $0.008 per unit',
      'Total due',
    ]);
  });

  it('keeps the base fee and total on a free plan with no usage', () => {
    const lines = invoiceLinesFor(
      { ...plan, tier: 'FREE', baseFee: 0 },
      { units: 0, tokens: 0 },
    );
    expect(lines.map((line) => line.kind)).toEqual(['BASE', 'TOTAL']);
  });
});
