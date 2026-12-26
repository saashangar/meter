// What one agent's customers actually consume, priced at today's rates. The
// calculator's kind of cost list, built from real events instead of examples.

import { priceAt, type PriceRow } from './cost';
import type { CostRate } from './estimate';

/** One agent's cost lines over a recent stretch, summed by item and kind. */
export interface CostMix {
  /** Usage units of the events that served someone */
  units: number;
  /** Customers who sent those events */
  customers: number;
  lines: {
    item: string;
    kind: 'setup' | 'running';
    /** Summed units of the lines Meter priced; 0 when the app sent amounts */
    quantity: number;
    /** Summed dollars of the lines the app sent as amounts */
    amount: number;
  }[];
}

/**
 * Running costs per usage unit, setup costs per customer. Null when there is
 * nothing to go on, or an item has no price in force: no guess is better than
 * a wrong one.
 */
export function ratesFromMix(mix: CostMix, prices: readonly PriceRow[], now: Date): CostRate[] | null {
  if (!(mix.units > 0) || !(mix.customers > 0) || !mix.lines.length) return null;
  const rates: CostRate[] = [];
  for (const line of mix.lines) {
    const price = line.quantity ? priceAt(prices, line.item, now) : undefined;
    if (line.quantity && !price) return null;
    const total = line.quantity * Number(price?.unitPrice ?? 0) + line.amount;
    rates.push(
      line.kind === 'setup'
        ? { name: line.item, rate: total / mix.customers, per: 'month' }
        : { name: line.item, rate: total / mix.units, per: 'unit' },
    );
  }
  return rates;
}
