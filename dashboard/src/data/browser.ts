import {
  arrivalEvent,
  DEMO_AGENTS,
  DEMO_ARRIVALS,
  DEMO_CUSTOMERS,
  demoEvents,
  demoPriceRows,
  fromMicros,
  lineCost,
  monthMargins,
  monthOf,
  monthRange,
  priceAt,
  rollup,
  suggestPlan,
  toMicros,
  type DemoCustomer,
  type DemoEvent,
  type MarginPerson,
} from 'meter-core';
import type {
  BillCheckView,
  CostLineView,
  FeedItemView,
  MarginsView,
  NeedView,
  PlanChangeView,
  PlanRefView,
  PriceView,
  TimelineEventView,
  TimelineView,
} from '../api/generated/models';
import { ApiError } from '../lib/fetcher';
import type { DemoControls, MeterSource } from './source';

// The demo with no server. The world is rebuilt from the shared fixture and
// the moment it was seeded, so only what the visitor changed is kept in
// localStorage: dismissals, plan changes, bills and who walked in. The
// numbers run through the same meter-core functions as the API.

const KEY = 'meter-demo-v1';

interface Saved {
  v: 1;
  seededAt: string;
  dismissals: { id: string; customerId: string; month: string }[];
  nextPlans: Record<string, string>;
  bills: Record<string, number>;
  arrivals: { customer: DemoCustomer; at: string }[];
}

interface Plan {
  id: string;
  agentId: string;
  tier: string;
  name: string;
  baseFee: string;
  includedUnits: number;
  overageRate: string;
  includedTokens: number;
  tokenOveragePerMillion: string;
}
interface Customer {
  id: string;
  name: string;
  agentId: string;
  planId: string;
  createdAt: string | null;
}
interface CostedEvent {
  event: DemoEvent;
  lines: CostLineView[];
  cost: ReturnType<typeof rollup>;
}
interface World {
  saved: Saved;
  plans: Plan[];
  customers: Customer[];
  prices: (PriceView & { effectiveFromDate: Date })[];
  events: CostedEvent[];
}

const fresh = (now = new Date()): Saved => ({ v: 1, seededAt: now.toISOString(), dismissals: [], nextPlans: {}, bills: {}, arrivals: [] });

function read(storage: Storage | null): Saved {
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null') as Saved | null;
    // a new month starts the demo over: its story is always this month and last
    if (saved?.v === 1 && monthOf(new Date(saved.seededAt)) === monthOf(new Date())) return saved;
  } catch {
    // unreadable state starts fresh
  }
  return fresh();
}

const planId = (agent: string, tier: string) => `${agent}:${tier}`;
const agentOf = (slug: string) => DEMO_AGENTS.find((a) => a.slug === slug)!;

function build(saved: Saved): World {
  const seeded = new Date(saved.seededAt);
  const plans: Plan[] = DEMO_AGENTS.flatMap((a) =>
    a.plans.map((p) => ({ ...p, id: planId(a.slug, p.tier), agentId: a.slug, includedTokens: 0, tokenOveragePerMillion: '0' })),
  );
  const prices = demoPriceRows(seeded).map((p) => ({
    id: `${p.item}@${p.effectiveFrom.toISOString().slice(0, 10)}`,
    item: p.item,
    unit: p.unit,
    unitPrice: Number(p.unitPrice),
    effectiveFrom: p.effectiveFrom.toISOString(),
    effectiveFromDate: p.effectiveFrom,
  }));
  const customer = (c: DemoCustomer, createdAt: string | null): Customer => ({
    id: c.slug,
    name: c.name,
    agentId: c.agent,
    planId: planId(c.agent, c.tier),
    createdAt,
  });
  const customers = [
    ...DEMO_CUSTOMERS.map((c) => customer(c, null)),
    ...saved.arrivals.map((a) => customer(a.customer, a.at)),
  ];
  const raw = [...demoEvents(seeded), ...saved.arrivals.map((a) => arrivalEvent(a.customer, new Date(a.at)))];
  const events = raw.map((event) => {
    const lines: CostLineView[] = event.cost_lines.map((l) => {
      const p = priceAt(prices, l.item, event.timestamp)!;
      return {
        item: l.item,
        kind: l.kind ?? 'running',
        units: l.units,
        amount: lineCost(l.units, p.unitPrice),
        unitPrice: p.unitPrice,
        priceId: p.id,
        priceEffectiveFrom: p.effectiveFrom,
      };
    });
    return { event, lines, cost: rollup(lines) };
  });
  return { saved, plans, customers, prices, events };
}

const notFound = () => new ApiError(404, { message: 'Customer not found' });
const refused = (message: string) => new ApiError(422, { message });


export function browserSource(storage: Storage | null = safeStorage()): MeterSource & { demo: DemoControls } {
  let world = build(read(storage));
  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(world.saved));
    } catch {
      // storage full or blocked: the demo keeps working for this visit
    }
  };
  const change = (fn: (s: Saved) => void) => {
    fn(world.saved);
    save();
    world = build(world.saved);
  };

  const inMonth = (month: string) => {
    const { start, end } = monthRange(month);
    return world.events.filter((e) => {
      const t = new Date(e.event.timestamp);
      return t >= start && t < end;
    });
  };

  const customerOf = (id: string) => {
    const c = world.customers.find((x) => x.id === id);
    if (!c) throw notFound();
    return c;
  };
  const planRef = (id: string | undefined): PlanRefView | null => {
    const p = world.plans.find((x) => x.id === id);
    return p ? { id: p.id, tier: p.tier, name: p.name } : null;
  };

  function usageOf(month: string) {
    const usage = new Map<string, { units: string; tokens: string }>();
    const costs = new Map<string, { setup: string; running: string }>();
    const hundredths = new Map<string, number>();
    const micros = new Map<string, { setup: bigint; running: bigint }>();
    for (const { event, cost } of inMonth(month)) {
      hundredths.set(event.customer, (hundredths.get(event.customer) ?? 0) + Math.round((event.units ?? 0) * 100));
      const m = micros.get(event.customer) ?? { setup: 0n, running: 0n };
      micros.set(event.customer, { setup: m.setup + toMicros(cost.setup), running: m.running + toMicros(cost.running) });
    }
    for (const [id, h] of hundredths) usage.set(id, { units: (h / 100).toFixed(2), tokens: '0' });
    for (const [id, m] of micros) costs.set(id, { setup: String(fromMicros(m.setup)), running: String(fromMicros(m.running)) });
    return { usage, costs };
  }

  function margins(month: string): MarginsView {
    const { end } = monthRange(month);
    const { usage, costs } = usageOf(month);
    const people: MarginPerson[] = world.customers.map((c) => {
      const agent = agentOf(c.agentId);
      const plan = world.plans.find((p) => p.id === c.planId)!;
      return { customerId: c.id, customerName: c.name, agentId: agent.slug, agentName: agent.name, plan, createdAt: c.createdAt };
    });
    // the API's order: agents by name, then customers by name
    people.sort((a, b) => a.agentName.localeCompare(b.agentName) || a.customerName.localeCompare(b.customerName));
    const agents = [...DEMO_AGENTS]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => ({ agentId: a.slug, agentName: a.name, kind: a.kind }));
    return monthMargins({ month, end, people, usage, costs, agents });
  }

  const feedItem = ({ event, cost }: CostedEvent): FeedItemView => {
    const c = customerOf(event.customer);
    const agent = agentOf(c.agentId);
    return {
      id: event.event_id,
      customerId: c.id,
      customerName: c.name,
      agentId: agent.slug,
      agentName: agent.name,
      agentKind: agent.kind,
      outcome: event.outcome,
      timestamp: event.timestamp,
      cost: cost.total,
    };
  };

  const planChange = (customerId: string): PlanChangeView => {
    const c = customerOf(customerId);
    // demo periods are calendar months
    const { end } = monthRange(monthOf(new Date()));
    return {
      customerId,
      currentPlan: planRef(c.planId)!,
      nextPlan: planRef(world.saved.nextPlans[customerId]),
      startsAt: end.toISOString(),
    };
  };

  const demo: DemoControls = {
    arrived: () => world.saved.arrivals.length > 0,
    async arrive() {
      const next = DEMO_ARRIVALS[world.saved.arrivals.length];
      if (!next) return null;
      change((s) => s.arrivals.push({ customer: next, at: new Date().toISOString() }));
      return feedItem(world.events.find((e) => e.event.customer === next.slug)!);
    },
    reset() {
      world = build(fresh());
      save();
    },
  };

  return {
    kind: 'browser',
    demo,
    signIn: async () => undefined,
    margins: async (month) => margins(month),
    async needs(month) {
      const m = margins(month);
      const { usage } = usageOf(month);
      const needs: NeedView[] = m.customers
        .filter((c) => c.losing)
        .sort((a, b) => b.loss - a.loss)
        .map((row) => {
          const c = customerOf(row.customerId);
          const pick = suggestPlan(
            { planId: c.planId, charged: row.charged, cost: row.cost },
            world.plans.filter((p) => p.agentId === c.agentId),
            usage.get(c.id) ?? { units: '0', tokens: '0' },
          );
          return {
            ...row,
            agentKind: agentOf(c.agentId).kind,
            dismissalId: world.saved.dismissals.find((d) => d.customerId === c.id && d.month === month)?.id ?? null,
            nextPlan: planRef(world.saved.nextPlans[c.id]),
            suggestedPlan: pick ? { ...planRef(pick.plan.id)!, charged: pick.charged } : null,
          };
        });
      return { month, needs };
    },
    feed: async (limit) =>
      [...world.events]
        .sort((a, b) => b.event.timestamp.localeCompare(a.event.timestamp) || b.event.event_id.localeCompare(a.event.event_id))
        .slice(0, limit)
        .map(feedItem),
    async leaveForNow(customerId, month) {
      customerOf(customerId);
      const existing = world.saved.dismissals.find((d) => d.customerId === customerId && d.month === month);
      if (existing) return existing;
      const dismissal = { id: `dismissal-${customerId}-${month}-${Date.now()}`, customerId, month };
      change((s) => s.dismissals.push(dismissal));
      return dismissal;
    },
    async undoLeave(id) {
      const had = world.saved.dismissals.some((d) => d.id === id);
      change((s) => (s.dismissals = s.dismissals.filter((d) => d.id !== id)));
      return { id, deleted: had };
    },
    async changePlan(customerId, planId) {
      const c = customerOf(customerId);
      const plan = world.plans.find((p) => p.id === planId);
      if (!plan || plan.agentId !== c.agentId) throw refused("Pick one of this customer's agent's plans");
      if (plan.id === c.planId) throw refused('The customer is already on that plan');
      change((s) => (s.nextPlans[customerId] = planId));
      return planChange(customerId);
    },
    async cancelPlanChange(customerId) {
      customerOf(customerId);
      change((s) => delete s.nextPlans[customerId]);
      return planChange(customerId);
    },
    async timeline(customerId, month): Promise<TimelineView> {
      const c = customerOf(customerId);
      const agent = agentOf(c.agentId);
      const row = margins(month).customers.find((r) => r.customerId === customerId)!;
      const events: TimelineEventView[] = inMonth(month)
        .filter((e) => e.event.customer === customerId)
        .sort((a, b) => b.event.timestamp.localeCompare(a.event.timestamp))
        .slice(0, 200)
        .map(({ event, lines, cost }) => ({
          id: event.event_id,
          eventId: event.event_id,
          eventType: event.eventType,
          units: event.units ?? 0,
          outcome: event.outcome,
          timestamp: event.timestamp,
          invoiceId: null,
          durationMs: event.duration_ms,
          traceId: event.trace_id ?? null,
          cost,
          costLines: lines,
        }));
      return {
        ...row,
        month,
        agentKind: agent.kind,
        currentPlan: planRef(c.planId)!,
        nextPlan: planRef(world.saved.nextPlans[customerId]),
        events,
      };
    },
    prices: async () => world.prices.map(({ effectiveFromDate: _, ...p }) => p),
    async billCheck(month) {
      const meter = fromMicros(inMonth(month).reduce((s, e) => s + toMicros(e.cost.total), 0n));
      const bill = world.saved.bills[month];
      if (bill === undefined) return { month, bill: null, meter, gap: null, gapShare: null, match: null } satisfies BillCheckView;
      const gap = fromMicros(toMicros(meter) - toMicros(bill));
      const gapShare = Math.round((Math.abs(gap) / bill) * 10_000) / 10_000;
      return { month, bill, meter, gap, gapShare, match: gapShare < 0.01 };
    },
    async enterBill(month, amount) {
      change((s) => (s.bills[month] = Math.round(amount * 100) / 100));
      return this.billCheck(month);
    },
  };
}

function safeStorage(): Storage | null {
  try {
    const s = window.localStorage;
    s.getItem(KEY);
    return s;
  } catch {
    return null;
  }
}
