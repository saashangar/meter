// The calculator: what a founder would keep, before anything is connected.
// These are projections in plain dollars, not bills, so they use ordinary
// numbers and round once for display. Bills go through plan.ts and money.ts.

export type ChargeHow = 'month' | 'go' | 'both';

/** One provider cost: per unit of usage, or a flat amount per customer a month. */
export interface CostRate {
  name: string;
  rate: number;
  per: 'unit' | 'month';
}

export interface EstimateInput {
  customers: number;
  how: ChargeHow;
  /** Monthly price, for month and both */
  price: number;
  /** Units included in the monthly price, for both */
  included: number;
  /** Price of one unit, for go, or of one unit past what's included, for both */
  rate: number;
  /** Units one customer uses a month */
  usage: number;
  costs: CostRate[];
}

/**
 * Where one customer loses money, in units a month. `from` and `to` bound a
 * stretch of usage (to may be Infinity). An empty list: never.
 */
export type LossStretch = { from: number; to: number };

export interface Estimate {
  make: number;
  cost: number;
  keep: number;
  /** What one customer pays a month */
  bill: number;
  lines: { name: string; rate: number; per: 'unit' | 'month'; total: number }[];
  perUnit: number;
  fixed: number;
  loss: LossStretch[];
}

export function billFor(how: ChargeHow, price: number, included: number, rate: number, usage: number) {
  if (how === 'month') return price;
  if (how === 'go') return rate * usage;
  return price + Math.max(0, usage - included) * rate;
}

export function estimate(input: EstimateInput): Estimate {
  const { customers: n, how, price, included, rate, usage } = input;
  let perUnit = 0;
  let fixed = 0;
  const lines = input.costs.map((c) => {
    if (c.per === 'month') fixed += c.rate;
    else perUnit += c.rate;
    const one = c.per === 'month' ? c.rate : c.rate * usage;
    return { name: c.name, rate: c.rate, per: c.per, total: one * n };
  });
  const bill = billFor(how, price, included, rate, usage);
  const make = n * bill;
  const cost = lines.reduce((s, l) => s + l.total, 0);
  return { make, cost, keep: make - cost, bill, lines, perUnit, fixed, loss: lossStretches(input, perUnit, fixed) };
}

function lossStretches(input: EstimateInput, perUnit: number, fixed: number): LossStretch[] {
  const { how, price, included, rate } = input;
  if (how === 'month') {
    // one stretch from where cost passes the price, forever
    return [{ from: perUnit > 0 ? (price - fixed) / perUnit : price >= fixed ? Infinity : 0, to: Infinity }];
  }
  const gap = rate - perUnit;
  if (how === 'go') {
    if (gap <= 0) return [{ from: 0, to: Infinity }];
    return fixed > 0 ? [{ from: 0, to: fixed / gap }] : [];
  }
  const atIncluded = price - fixed - perUnit * included;
  if (atIncluded >= 0) {
    if (gap >= 0) return [];
    return [{ from: included + atIncluded / -gap, to: Infinity }];
  }
  const from = Math.max(0, perUnit > 0 ? (price - fixed) / perUnit : 0);
  return [{ from, to: gap > 0 ? included - atIncluded / gap : Infinity }];
}
