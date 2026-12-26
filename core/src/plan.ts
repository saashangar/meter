import { fromCents, roundDiv, scaled } from './money';

/**
 * Plan math: what a customer is charged for a period. Money is computed in
 * integers and rounded half up to cents once per line, so totals always equal
 * the sum of their lines.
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
  units: string | number; // non-token units, 2 decimals
  tokens: string | number; // whole tokens
}

/** What one customer pays, as a founder says it: a fee a month, a price a unit, or both. */
export type Pay =
  | { how: 'month'; monthly: number }
  | { how: 'go'; rate: number }
  | { how: 'both'; monthly: number; included: number; rate: number };

/** The same as plan figures, so billing has one path. */
export const planFigures = (pay: Pay) => ({
  baseFee: pay.how === 'go' ? 0 : pay.monthly,
  includedUnits: pay.how === 'both' ? pay.included : 0,
  overageRate: pay.how === 'month' ? 0 : pay.rate,
});

/** A plan made for one customer: it bills them and is never offered to another. */
export const OWN_TIER = 'OWN-';
export const OWN_PLAN_NAMES: Record<Pay['how'], string> = {
  month: 'Monthly',
  go: 'Pay-as-you-go',
  both: 'Monthly plus usage',
};

/** monthly = a flat fee, usage = pay as you go, both = a fee with metered overage. */
export type PlanKind = 'monthly' | 'usage' | 'both';

const positive = (value: bigint) => (value > 0n ? value : 0n);

export function planKind(plan: Plan): PlanKind {
  const fee = scaled(plan.baseFee || 0, 2) > 0n;
  const metered =
    scaled(plan.overageRate || 0, 4) > 0n ||
    scaled(plan.tokenOveragePerMillion || 0, 4) > 0n;
  if (fee && metered) return 'both';
  return metered ? 'usage' : 'monthly';
}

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
    10_000n,
  );
  // tokens * (dollars per 1M * 1e4) = dollars * 1e10; cents = that / 1e8
  const tokenCents = roundDiv(
    tokenOver * scaled(plan.tokenOveragePerMillion || 0, 4),
    100_000_000n,
  );

  return {
    baseFee: fromCents(baseCents),
    overageUnits: Number(unitOver) / 100,
    unitOverageFee: fromCents(unitCents),
    overageTokens: Number(tokenOver),
    tokenOverageFee: fromCents(tokenCents),
    overageFee: fromCents(unitCents + tokenCents),
    totalAmount: fromCents(baseCents + unitCents + tokenCents),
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
  plan.tier?.startsWith(OWN_TIER) ? 'Own price plan' : plan.tier ? `${plan.tier[0]}${plan.tier.slice(1).toLowerCase()} plan` : 'Plan';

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
