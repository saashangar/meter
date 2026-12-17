import { fromMicros, MICROS, roundDiv, scaled, toMicros } from './money';

/** setup = making the agent ready (docs embedded, pages re-read); running = serving (calls, chats, images, runs). */
export type CostKind = 'setup' | 'running';
export const COST_KINDS: readonly CostKind[] = ['setup', 'running'];

export interface PriceRow {
  item: string;
  unitPrice: string | number; // dollars per unit, up to 9 decimals (per-token prices are tiny)
  effectiveFrom: Date | string;
}

const time = (value: Date | string) => new Date(value).getTime();

/**
 * The price of `item` in force at `at`: the row with the latest
 * effectiveFrom that is not after `at`. Undefined when none applies.
 */
export function priceAt<T extends PriceRow>(
  rows: readonly T[],
  item: string,
  at: Date | string,
): T | undefined {
  const moment = time(at);
  let best: T | undefined;
  for (const row of rows) {
    if (row.item !== item || time(row.effectiveFrom) > moment) continue;
    if (!best || time(row.effectiveFrom) > time(best.effectiveFrom)) best = row;
  }
  return best;
}

/** Unit prices keep 9 decimals: $0.15 per million tokens is 0.00000015 a token. */
export const PRICE_DECIMALS = 9;

/** units × unit price in dollars, rounded half up to the micro-dollar. */
export function lineCost(units: string | number, unitPrice: string | number) {
  const micros = roundDiv(
    scaled(units, MICROS) * scaled(unitPrice, PRICE_DECIMALS),
    10n ** BigInt(PRICE_DECIMALS),
  );
  return fromMicros(micros);
}

export interface CostLineLike {
  kind: CostKind;
  amount: string | number; // dollars
}

export interface CostRollup {
  total: number;
  setup: number;
  running: number;
}

/** One total for any set of cost lines, split by kind. */
export function rollup(lines: readonly CostLineLike[]): CostRollup {
  let setup = 0n;
  let running = 0n;
  for (const line of lines) {
    if (line.kind === 'setup') setup += toMicros(line.amount);
    else running += toMicros(line.amount);
  }
  return {
    total: fromMicros(setup + running),
    setup: fromMicros(setup),
    running: fromMicros(running),
  };
}

export interface MarginInput {
  charged: string | number;
  setup: string | number;
  running: string | number;
}

export interface Margin {
  charged: number;
  cost: number;
  keep: number;
  losing: boolean;
  /** How much the founder is losing, 0 when not losing. */
  loss: number;
  /** Charged minus running cost covers the setup cost. */
  setupPaidBack: boolean;
}

/** What the founder keeps from a customer or agent. */
export function margin(input: MarginInput): Margin {
  const charged = toMicros(input.charged);
  const setup = toMicros(input.setup);
  const running = toMicros(input.running);
  const keep = charged - setup - running;
  return {
    charged: fromMicros(charged),
    cost: fromMicros(setup + running),
    keep: fromMicros(keep),
    losing: keep < 0n,
    loss: fromMicros(keep < 0n ? -keep : 0n),
    setupPaidBack: charged - running >= setup,
  };
}
