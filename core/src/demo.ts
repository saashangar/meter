// The demo data set. The backend seeds it into Postgres and the in-browser
// demo builds its store from it, so both show the same founder, the same
// customers and the same numbers. Dates are relative to now: the demo always
// shows this month and last.
//
// The story: Doug's Dental pays $149 a month on Reception, and this month his
// 312 calls cost $190. Doug is the customer losing the founder the most.

import { monthOf, monthRange } from './period';

export type DemoKind = 'voice' | 'chatbot' | 'coding';

export interface DemoPlan {
  tier: string;
  name: string;
  baseFee: string;
  includedUnits: number;
  overageRate: string;
}

export interface DemoAgent {
  slug: string;
  name: string;
  kind: DemoKind;
  plans: DemoPlan[];
}

export interface DemoPrice {
  item: string;
  unit: string;
  unitPrice: string;
  /** Takes effect on the 1st of the month this many months before the current one */
  monthsAgo: number;
}

export interface DemoCustomer {
  slug: string;
  name: string;
  agent: string;
  tier: string;
}

export interface DemoCostLine {
  item: string;
  kind?: 'setup' | 'running';
  units: number;
}

/** One event as the ingest API takes it, plus whose it is. */
export interface DemoEvent {
  customer: string;
  event_id: string;
  eventType: 'COMPUTE' | 'API_CALL';
  units?: number;
  outcome: 'booked' | 'resolved' | 'failed' | 'none';
  timestamp: string;
  duration_ms: number;
  trace_id?: string;
  cost_lines: DemoCostLine[];
}

export const DEMO_AGENTS: DemoAgent[] = [
  {
    slug: 'molly',
    name: 'Molly',
    kind: 'voice',
    plans: [
      { tier: 'RECEPTION', name: 'Reception', baseFee: '149.00', includedUnits: 0, overageRate: '0' },
      { tier: 'PLUS', name: 'Reception Plus', baseFee: '249.00', includedUnits: 0, overageRate: '0' },
      { tier: 'FLEX', name: 'Flex', baseFee: '49.00', includedUnits: 500, overageRate: '0.25' },
    ],
  },
  {
    slug: 'chatty',
    name: 'Chatty',
    kind: 'chatbot',
    plans: [
      { tier: 'STARTER', name: 'Starter', baseFee: '99.00', includedUnits: 0, overageRate: '0' },
      { tier: 'SHOP', name: 'Shop', baseFee: '129.00', includedUnits: 0, overageRate: '0' },
      { tier: 'GO', name: 'Pay as you chat', baseFee: '0', includedUnits: 0, overageRate: '0.10' },
    ],
  },
  {
    slug: 'patch',
    name: 'Patch',
    kind: 'coding',
    plans: [
      { tier: 'TEAM', name: 'Team', baseFee: '299.00', includedUnits: 0, overageRate: '0' },
      { tier: 'SCALE', name: 'Scale', baseFee: '199.00', includedUnits: 100, overageRate: '2.50' },
    ],
  },
];

/** Provider prices with their history: a price change counts from its date. */
export const DEMO_PRICES: DemoPrice[] = [
  { item: 'telephony', unit: 'minute', unitPrice: '0.014', monthsAgo: 9 },
  { item: 'telephony', unit: 'minute', unitPrice: '0.013', monthsAgo: 3 },
  { item: 'speech_to_text', unit: 'minute', unitPrice: '0.0092', monthsAgo: 6 },
  { item: 'speech_to_text', unit: 'minute', unitPrice: '0.0077', monthsAgo: 0 },
  { item: 'voice_model', unit: 'minute', unitPrice: '0.082', monthsAgo: 9 },
  { item: 'voice_model', unit: 'minute', unitPrice: '0.071', monthsAgo: 4 },
  { item: 'voice_model', unit: 'minute', unitPrice: '0.063', monthsAgo: 0 },
  { item: 'text_to_speech', unit: 'minute', unitPrice: '0.068', monthsAgo: 6 },
  { item: 'text_to_speech', unit: 'minute', unitPrice: '0.062', monthsAgo: 0 },
  { item: 'chat_model', unit: 'chat', unitPrice: '0.021', monthsAgo: 9 },
  { item: 'doc_search', unit: 'chat', unitPrice: '0.004', monthsAgo: 9 },
  { item: 'site_reread', unit: 'run', unitPrice: '22', monthsAgo: 9 },
  { item: 'coding_model', unit: 'run', unitPrice: '6.80', monthsAgo: 9 },
  { item: 'coding_model', unit: 'run', unitPrice: '6.40', monthsAgo: 0 },
  { item: 'sandbox', unit: 'minute', unitPrice: '0.018', monthsAgo: 9 },
];

export const DEMO_CUSTOMERS: DemoCustomer[] = [
  { slug: 'doug', name: "Doug's Dental", agent: 'molly', tier: 'RECEPTION' },
  { slug: 'oak', name: 'Oak Street Physio', agent: 'molly', tier: 'PLUS' },
  { slug: 'harbor', name: 'Harbor Vet', agent: 'molly', tier: 'FLEX' },
  { slug: 'rina', name: "Rina's Boutique", agent: 'chatty', tier: 'STARTER' },
  { slug: 'maple', name: 'Maple & Son Plumbing', agent: 'chatty', tier: 'SHOP' },
  { slug: 'corner', name: 'Corner Books', agent: 'chatty', tier: 'GO' },
  { slug: 'koval', name: 'Koval Logistics', agent: 'patch', tier: 'TEAM' },
  { slug: 'fern', name: 'Fern Analytics', agent: 'patch', tier: 'TEAM' },
];

/** New customers the in-browser demo has walk in, one at a time. */
export const DEMO_ARRIVALS: DemoCustomer[] = [
  { slug: 'oakvet', name: 'Oak Street Vet', agent: 'molly', tier: 'RECEPTION' },
  { slug: 'birch', name: 'Birch Lane Optics', agent: 'molly', tier: 'FLEX' },
  { slug: 'sunny', name: 'Sunny Paws Grooming', agent: 'chatty', tier: 'GO' },
  { slug: 'northside', name: 'Northside Studio', agent: 'patch', tier: 'TEAM' },
];

/** What each customer does in a month: 0 is this month, 1 is last month. */
interface Month {
  count: number;
  /** Minutes of talk (voice) or of sandbox (coding), in hundredths, across all events */
  hundredths?: number;
  booked?: number;
  failed?: number;
  setupRuns?: number;
}
const MONTHS: Record<string, [Month, Month]> = {
  // 1,304.05 minutes at $0.1457 a minute: $190.00 against $149
  doug: [{ count: 312, hundredths: 130_405, booked: 41, failed: 3 }, { count: 280, hundredths: 115_000, booked: 35, failed: 2 }],
  oak: [{ count: 150, hundredths: 60_000, booked: 30 }, { count: 140, hundredths: 56_000, booked: 28 }],
  harbor: [{ count: 110, hundredths: 100_000, booked: 25, failed: 1 }, { count: 100, hundredths: 90_000, booked: 22 }],
  rina: [{ count: 150, setupRuns: 1 }, { count: 140, setupRuns: 1 }],
  maple: [{ count: 200, booked: 12, setupRuns: 1 }, { count: 190, booked: 10, setupRuns: 1 }],
  corner: [{ count: 160, failed: 4 }, { count: 150, failed: 3 }],
  // 45 runs at $6.40 and 1,388.89 sandbox minutes: $313.00 against $299
  koval: [{ count: 45, hundredths: 138_889, failed: 4 }, { count: 40, hundredths: 120_000, failed: 3 }],
  fern: [{ count: 20, hundredths: 50_000 }, { count: 18, hundredths: 45_000 }],
};

const DAY = 86_400_000;

/** The 1st of the month, `monthsAgo` months before the month of `now`. */
export function monthStart(now: Date, monthsAgo: number): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1));
}

export function demoPriceRows(now: Date) {
  return DEMO_PRICES.map((p) => ({ item: p.item, unit: p.unit, unitPrice: p.unitPrice, effectiveFrom: monthStart(now, p.monthsAgo) }));
}

/** Split a total into `count` uneven, fixed parts that add up to it exactly. */
function split(total: number, count: number, seed: number): number[] {
  const weights = Array.from({ length: count }, (_, i) => 60 + ((i * 37 + seed * 11) % 81));
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  parts[count - 1] += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}

/** Which events in a month get an outcome: spread evenly, the same every time. */
function picks(count: number, from: number, size: number): Set<number> {
  // 41 and the event count share no factor for the counts above, so i*41 mod count visits every slot once
  const out = new Set<number>();
  for (let i = 0; i < count; i++) {
    const slot = (i * 41) % count;
    if (slot >= from && slot < from + size) out.add(i);
  }
  return out;
}

const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
const traceOf = (slug: string, month: string, i: number) => {
  let h = 2166136261;
  for (const c of `${slug}${month}${i}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return `tr_${hex(h)}${hex(Math.imul(h, 2654435761))}`;
};

const voiceLines = (minutes: number): DemoCostLine[] => [
  { item: 'telephony', units: minutes },
  { item: 'speech_to_text', units: minutes },
  { item: 'voice_model', units: minutes },
  { item: 'text_to_speech', units: minutes },
];
const chatLines: DemoCostLine[] = [
  { item: 'chat_model', units: 1 },
  { item: 'doc_search', units: 1 },
];

/** One customer's events for one month, spread from the 1st to now (or the month's end). */
export function demoMonthEvents(customer: DemoCustomer, kind: DemoKind, monthsAgo: 0 | 1, now: Date, script: Month): DemoEvent[] {
  const start = monthStart(now, monthsAgo);
  const month = monthOf(start);
  const { end } = monthRange(month);
  const until = Math.min(end.getTime(), now.getTime() - 60_000);
  const span = Math.max(until - start.getTime(), 1);
  const n = script.count;
  const amounts = script.hundredths ? split(script.hundredths, n, customer.slug.length) : [];
  const booked = picks(n, 0, script.booked ?? 0);
  const failed = picks(n, script.booked ?? 0, script.failed ?? 0);
  const at = (i: number, of: number) => new Date(start.getTime() + Math.floor(((i + 0.5) / of) * span)).toISOString();

  const events: DemoEvent[] = [];
  for (let i = 0; i < n; i++) {
    const id = `demo-${month}-${customer.slug}-${i + 1}`;
    const outcome = booked.has(i) ? 'booked' : failed.has(i) ? 'failed' : 'resolved';
    const base = { customer: customer.slug, event_id: id, outcome, timestamp: at(i, n) } as const;
    if (kind === 'voice') {
      const minutes = amounts[i] / 100;
      events.push({ ...base, eventType: 'COMPUTE', units: minutes, duration_ms: amounts[i] * 600, cost_lines: voiceLines(minutes), ...(outcome === 'failed' ? { trace_id: traceOf(customer.slug, month, i) } : {}) });
    } else if (kind === 'chatbot') {
      events.push({ ...base, eventType: 'API_CALL', units: 1, duration_ms: 60_000 + ((i * 7919) % 180_000), cost_lines: chatLines, ...(outcome === 'failed' ? { trace_id: traceOf(customer.slug, month, i) } : {}) });
    } else {
      const minutes = amounts[i] / 100;
      events.push({ ...base, eventType: 'COMPUTE', units: 1, duration_ms: amounts[i] * 600, trace_id: traceOf(customer.slug, month, i), cost_lines: [{ item: 'coding_model', units: 1 }, { item: 'sandbox', units: minutes }] });
    }
  }
  // the nightly site re-read is setup work: it makes the bot ready, it serves nobody
  for (let r = 0; r < (script.setupRuns ?? 0); r++) {
    events.push({
      customer: customer.slug,
      event_id: `demo-${month}-${customer.slug}-reread-${r + 1}`,
      eventType: 'API_CALL',
      outcome: 'none',
      timestamp: new Date(Math.min(start.getTime() + DAY / 24, until)).toISOString(),
      duration_ms: 362_000,
      cost_lines: [{ item: 'site_reread', kind: 'setup', units: 1 }],
    });
  }
  return events;
}

/** Every demo event for last month and this month, oldest first. */
export function demoEvents(now: Date): DemoEvent[] {
  const all: DemoEvent[] = [];
  for (const monthsAgo of [1, 0] as const) {
    for (const c of DEMO_CUSTOMERS) {
      const kind = DEMO_AGENTS.find((a) => a.slug === c.agent)!.kind;
      all.push(...demoMonthEvents(c, kind, monthsAgo, now, MONTHS[c.slug][monthsAgo]));
    }
  }
  return all.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

/** The first event of a customer who just walked in. */
export function arrivalEvent(customer: DemoCustomer, now: Date): DemoEvent {
  const kind = DEMO_AGENTS.find((a) => a.slug === customer.agent)!.kind;
  const [event] = demoMonthEvents(customer, kind, 0, new Date(now.getTime() + 60_000), {
    count: 1,
    hundredths: kind === 'voice' ? 392 : 1_240,
    booked: kind === 'voice' ? 1 : 0,
  });
  return { ...event, event_id: `demo-arrival-${customer.slug}-${now.getTime()}`, timestamp: now.toISOString() };
}

/** The founder's brand on the demo's buyer pages. */
export const DEMO_BRAND = 'Brightline Voice';

/** Bump when the way events are generated changes; the data below is fingerprinted on its own. */
const GENERATOR = 1;

/**
 * A fingerprint of the demo data set. The seed records it, so a test can
 * tell a stack seeded from older demo data from a wrong number.
 */
export const DEMO_FIXTURE_VERSION = (() => {
  const text = JSON.stringify([GENERATOR, DEMO_AGENTS, DEMO_PRICES, DEMO_CUSTOMERS, MONTHS]);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `demo-${(h >>> 0).toString(16).padStart(8, '0')}`;
})();
