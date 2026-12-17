/**
 * Pricing math. Money is computed with integers (BigInt) and rounded half up
 * to cents once per invoice line, so totals always equal the sum of lines.
 */
export interface Plan {
  tier?: string | null;
  baseFee: string | number;
  includedUnits: number;
  overageRate: string | number; // dollars per unit, 4 decimals
  includedTokens: number;
  tokenOveragePerMillion: string | number; // dollars per 1M tokens, 4 decimals
}

export interface Usage {
  units: string | number; // API calls and other unit events, 2 decimals
  tokens: string | number; // whole tokens
}

const scaled = (value: string | number, decimals: number) =>
  BigInt(Math.round(Number(value) * 10 ** decimals));

const roundDiv = (value: bigint, divisor: bigint) =>
  (value + divisor / BigInt(2)) / divisor;

const positive = (value: bigint) => (value > BigInt(0) ? value : BigInt(0));

export function price(plan: Plan, usage: Usage) {
  const unitOver = positive(
    scaled(usage.units, 2) - scaled(plan.includedUnits || 0, 2),
  );
  const tokenOver = positive(
    scaled(usage.tokens, 0) - scaled(plan.includedTokens || 0, 0),
  );

  const baseCents = scaled(plan.baseFee || 0, 2);
  // (units * 1e2) * (dollars * 1e4) = dollars * 1e6; cents = that / 1e4
  const unitCents = roundDiv(
    unitOver * scaled(plan.overageRate || 0, 4),
    BigInt(10_000),
  );
  // tokens * (dollars per 1M * 1e4) = dollars * 1e10; cents = that / 1e8
  const tokenCents = roundDiv(
    tokenOver * scaled(plan.tokenOveragePerMillion || 0, 4),
    BigInt(100_000_000),
  );

  const dollars = (cents: bigint) => Number(cents) / 100;

  return {
    baseFee: dollars(baseCents),
    overageUnits: Number(unitOver) / 100,
    unitOverageFee: dollars(unitCents),
    overageTokens: Number(tokenOver),
    tokenOverageFee: dollars(tokenCents),
    overageFee: dollars(unitCents + tokenCents),
    totalAmount: dollars(baseCents + unitCents + tokenCents),
  };
}

export interface InvoiceLine {
  kind: 'BASE' | 'INCLUDED' | 'OVERAGE' | 'TOTAL';
  description: string;
  quantity: number | null;
  amount: number;
}

const count = (value: number) =>
  value.toLocaleString('en-US', { maximumFractionDigits: 2 });

// rates carry up to four decimals: $12, $0.008
const rate = (value: string | number) =>
  `$${Number(value).toLocaleString('en-US', { maximumFractionDigits: 4 })}`;

const planName = (plan: Plan) =>
  plan.tier ? `${plan.tier[0]}${plan.tier.slice(1).toLowerCase()} plan` : 'Plan';

/**
 * The lines of an invoice. Empty lines are left out. TOTAL is always last
 * and equals the sum of the lines before it.
 */
export function invoiceLinesFor(plan: Plan, usage: Usage): InvoiceLine[] {
  const totals = price(plan, usage);
  const units = Math.min(Number(usage.units), plan.includedUnits || 0);
  const tokens = Math.min(Number(usage.tokens), plan.includedTokens || 0);
  const lines: InvoiceLine[] = [
    {
      kind: 'BASE',
      description: `${planName(plan)} · base fee`,
      quantity: 1,
      amount: totals.baseFee,
    },
    {
      kind: 'INCLUDED',
      description: `Units included · ${count(units)}`,
      quantity: units,
      amount: 0,
    },
    {
      kind: 'INCLUDED',
      description: `Tokens included · ${count(tokens)}`,
      quantity: tokens,
      amount: 0,
    },
    {
      kind: 'OVERAGE',
      description: `Unit overage · ${count(totals.overageUnits)} at ${rate(plan.overageRate)} per unit`,
      quantity: totals.overageUnits,
      amount: totals.unitOverageFee,
    },
    {
      kind: 'OVERAGE',
      description: `Token overage · ${count(totals.overageTokens)} at ${rate(plan.tokenOveragePerMillion)} per million`,
      quantity: totals.overageTokens,
      amount: totals.tokenOverageFee,
    },
  ];
  return [
    ...lines.filter((line) => line.quantity !== 0 || line.amount !== 0),
    {
      kind: 'TOTAL',
      description: 'Total due',
      quantity: null,
      amount: totals.totalAmount,
    },
  ];
}
