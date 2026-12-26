// Reads a pasted price list and says, row by row, what saving it would do.
// Nothing here saves anything.

import type { PriceView } from '../api/generated/models';

/** A price may be dated this far ahead: enough for an announced change, not for a mistyped year. */
export const MONTHS_AHEAD = 12;
/** A change by this factor, up or down, is pointed out. */
const BIG_JUMP = 3;
const UNIT = /^[a-z][a-z ]{0,23}$/;

export interface ImportRow {
  item: string;
  unit: string;
  price: number;
  since: string;
  /** The price in force today, if there is one */
  old: number | null;
  source: string | null;
  warnings: string[];
}
export interface Refused {
  label: string;
  why: string;
}
export type Review = { error: string } | { rows: ImportRow[]; refused: Refused[] };

const day = (d: Date) => d.toISOString().slice(0, 10);

export function reviewImport(text: string, prices: readonly PriceView[], costItems: readonly string[], now = new Date()): Review {
  let data: unknown;
  try {
    // an agent often wraps its answer in a code fence
    data = JSON.parse(text.trim().replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, ''));
  } catch {
    return { error: "This isn't valid JSON. Look for a missing bracket, quote or comma." };
  }
  if (!Array.isArray(data) || !data.length) return { error: 'This needs to be a list with at least one price, like the example in the box.' };

  const known = new Set([...prices.map((p) => p.item), ...costItems]);
  const today = day(now);
  const limit = new Date(now);
  limit.setUTCMonth(limit.getUTCMonth() + MONTHS_AHEAD);
  const taken = new Set(prices.map((p) => `${p.item} ${new Date(p.effectiveFrom).toISOString()}`));
  const rows: ImportRow[] = [];
  const refused: Refused[] = [];

  data.forEach((raw: unknown, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const { item, unit, price, since } = r;
    const label = typeof item === 'string' && item ? item : `Row ${i + 1}`;
    const no = (why: string) => void refused.push({ label, why });
    if (typeof item !== 'string' || !known.has(item)) return no("None of your events use this item, so it wasn't added. Check the spelling.");
    const history = prices.filter((p) => p.item === item).sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)));
    const current = history.find((p) => new Date(p.effectiveFrom) <= now) ?? history[history.length - 1];
    if (typeof unit !== 'string' || !UNIT.test(unit)) return no('Add a unit in small letters, like "minute".');
    if (current && unit !== current.unit) return no(`This is per ${unit}, but your price is per ${current.unit}. Convert it and try again.`);
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || Number(price.toFixed(9)) !== price) {
      return no('The price has to be a plain number in dollars, like 0.012, with up to 9 decimals.');
    }
    const at = typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since) ? new Date(`${since}T00:00:00Z`) : null;
    if (!at || Number.isNaN(at.getTime()) || day(at) !== since) return no('"since" has to be a real date, like 2026-01-31.');
    if (at > limit) return no(`The date is more than ${MONTHS_AHEAD} months away. Check the year.`);
    const key = `${item} ${at.toISOString()}`;
    if (taken.has(key)) return no(`You already have a price from ${since}.`);
    taken.add(key);
    const inForce = history.find((p) => new Date(p.effectiveFrom) <= at);
    if (inForce && inForce.unitPrice === price) return no('Nothing to change. This was already the price on that date.');

    const old = current ? current.unitPrice : null;
    const warnings: string[] = [];
    if (old !== null && old !== price && (old === 0 || price === 0 || price / old >= BIG_JUMP || old / price >= BIG_JUMP)) {
      warnings.push(
        !old || !price
          ? 'One of these prices is $0. Is that right?'
          : price > old
            ? `${(price / old).toFixed(1)} times today's price. Is the unit right?`
            : `Today's price is ${(old / price).toFixed(1)} times higher. Is the unit right?`,
      );
    }
    if (since < today) warnings.push('Dated before today. Usage already counted keeps its old price.');
    if (current && at < new Date(current.effectiveFrom)) warnings.push("There's a newer price already, so this one only goes into the history.");
    const source = typeof r.source === 'string' && /^https?:\/\//i.test(r.source) ? r.source : null;
    rows.push({ item, unit, price, since, old, source, warnings });
  });
  return { rows, refused };
}

/** What to hand an agent so its answer can be pasted straight back. */
export function agentPrompt(prices: readonly PriceView[], costItems: readonly string[], now = new Date()): string {
  const priced = [...new Set(prices.map((p) => p.item))].map((item) => {
    const rows = prices.filter((p) => p.item === item).sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)));
    return rows.find((p) => new Date(p.effectiveFrom) <= now) ?? rows[rows.length - 1];
  });
  // before there is any price, the items the events have named: their unit is not known yet
  const items = priced.length
    ? priced.map((p) => `- ${p.item}: dollars per ${p.unit} (I have $${p.unitPrice})`)
    : costItems.map((item) => `- ${item}: dollars per unit the provider bills it in`);
  return [
    "Find the current published price of each item below, on the provider's own pricing page.",
    "The item names come from my app. If you can't tell which provider or model one means, ask me first.",
    'Use the standard pay-as-you-go price in US dollars, without volume discounts.',
    '',
    ...items,
    '',
    'Then answer with only a JSON list in this shape, and no other text:',
    '[{"item": "<name above>", "unit": "<unit above>", "price": <dollars per that unit, as a number>, "since": "<YYYY-MM-DD>", "source": "<address of the page you read>"}]',
    '',
    `"since" is the date the price took effect. If the page doesn't give one, use today: ${day(now)}.`,
    "Keep my item names and units, and convert the provider's price into my unit.",
    "Leave out any item you couldn't check on the provider's page.",
  ].join('\n');
}
