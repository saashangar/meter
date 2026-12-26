import {
  arrivalEvent,
  DEMO_AGENTS,
  DEMO_ARRIVALS,
  DEMO_CUSTOMERS,
  demoEvents,
  demoForecastEvents,
  FORECAST,
  forecastWarning,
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
  ASK_FIRST,
  capDecision,
  capThresholds,
  DEMO_BRAND,
  decisionReason,
  LEVER_KEYS,
  LEVERS,
  type Cap,
  type Decision,
  type DemoCustomer,
  type DemoEvent,
  type MarginPerson,
  OWN_PLAN_NAMES,
  OWN_TIER,
  planFigures,
  type Pay,
  testEvent,
  TEST_ITEM,
} from 'meter-core';
import type {
  BillCheckView,
  BuyerLinkView,
  BuyerView,
  CapListView,
  CapStatusView,
  CapView,
  CustomerLeversView,
  LeverListView,
  LeverPullView,
  SetCapDto,
  SettingsView,
  CostLineView,
  FeedItemView,
  MarginsView,
  ForecastsView,
  ForecastView,
  WatchView,
  NeedView,
  PlanChangeView,
  PlanRefView,
  PriceView,
  TimelineEventView,
  TimelineView,
} from '../api/generated/models';
import { ApiError } from '../lib/fetcher';
import type { DemoControls, LeverKey, MeterSource } from './source';

// The demo with no server. The world is rebuilt from the shared fixture and
// the moment it was seeded, so only what the visitor changed is kept in
// localStorage: dismissals, plan changes, bills, who walked in, caps, lever
// pulls and buyer links. The
// numbers run through the same meter-core functions as the API.

const KEY = 'meter-demo-v1';

interface Saved {
  v: 1;
  seededAt: string;
  dismissals: { id: string; customerId: string; month: string }[];
  nextPlans: Record<string, string>;
  bills: Record<string, number>;
  arrivals: { customer: DemoCustomer; at: string }[];
  // the brake
  caps: Record<string, Cap>;
  decisions: Record<string, Decision>;
  changes: { id: string; customerId: string; from: Decision; to: Decision; spent: number; at: string }[];
  leversOff: LeverKey[];
  pulls: { id: string; customerId: string; lever: LeverKey; from: string; to: string; status: 'done' | 'undone'; createdAt: string }[];
  links: Record<string, string>;
  // the forecast: when Rina's chats started climbing, and who is watched for what
  forecastAt: string | null;
  watches: Record<string, number>;
  // customers added here, each with what they pay
  added: { id: string; name: string; agentId: string; pay: Pay; at: string }[];
  // prices added here, and when: what was already counted keeps its price
  addedPrices: (PriceView & { addedAt: string })[];
  testEvents: { id: string; customerId: string; at: string }[];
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
  /** made for one customer: never offered to another */
  own?: boolean;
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

const fresh = (now = new Date()): Saved => ({
  v: 1,
  seededAt: now.toISOString(),
  dismissals: [],
  nextPlans: {},
  bills: {},
  arrivals: [],
  caps: {},
  decisions: {},
  changes: [],
  leversOff: [],
  pulls: [],
  links: {},
  forecastAt: null,
  watches: {},
  added: [],
  addedPrices: [],
  testEvents: [],
});

function read(storage: Storage | null): Saved {
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null') as Saved | null;
    // a new month starts the demo over: its story is always this month and last
    // fields added since a visitor's last time start empty
    if (saved?.v === 1 && monthOf(new Date(saved.seededAt)) === monthOf(new Date())) return { ...fresh(), ...saved };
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
  const addedPrices = saved.addedPrices.map(({ addedAt, ...p }) => ({ ...p, effectiveFromDate: new Date(p.effectiveFrom), addedAt }));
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
  for (const a of saved.added) {
    const figures = planFigures(a.pay);
    const match = plans.find(
      (p) =>
        p.agentId === a.agentId && !p.own && Number(p.baseFee) === figures.baseFee && Number(p.overageRate) === figures.overageRate &&
        (!figures.overageRate || p.includedUnits === figures.includedUnits),
    );
    const plan = match ?? {
      id: planId(a.agentId, `${OWN_TIER}${a.id}`), agentId: a.agentId, tier: `${OWN_TIER}${a.id}`, name: OWN_PLAN_NAMES[a.pay.how],
      baseFee: String(figures.baseFee), includedUnits: figures.includedUnits, overageRate: String(figures.overageRate),
      includedTokens: 0, tokenOveragePerMillion: '0', own: true,
    };
    if (!match) plans.push(plan);
    customers.push({ id: a.id, name: a.name, agentId: a.agentId, planId: plan.id, createdAt: a.at });
  }
  const raw = [
    ...demoEvents(seeded),
    ...saved.arrivals.map((a) => arrivalEvent(a.customer, new Date(a.at))),
    ...((saved.forecastAt && demoForecastEvents(new Date(saved.forecastAt))) || []),
  ];
  const events = raw.map((event) => {
    const lines: CostLineView[] = event.cost_lines.map((l) => {
      const usable = [...prices, ...addedPrices.filter((a) => a.addedAt <= event.timestamp)];
      const p = priceAt(usable, l.item, event.timestamp)!;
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
  // a test event costs nothing, so no price is looked up
  for (const t of saved.testEvents) {
    const lines: CostLineView[] = [{ item: TEST_ITEM, kind: 'running', units: null, amount: 0, unitPrice: null, priceId: null, priceEffectiveFrom: null }];
    events.push({ event: { ...testEvent(t.id), customer: t.customerId, outcome: 'none', timestamp: t.at, duration_ms: null } as unknown as DemoEvent, lines, cost: rollup(lines) });
  }
  return { saved, plans, customers, prices: [...prices, ...addedPrices.map(({ addedAt: _, ...p }) => p)], events };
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
      change((s) => evaluate(s, next.slug));
      return feedItem(world.events.find((e) => e.event.customer === next.slug)!);
    },
    reset() {
      world = build(fresh());
      save();
    },
    forecastArrived: () => world.saved.forecastAt !== null,
    async forecastArrives() {
      const at = new Date();
      if (!demoForecastEvents(at)) return false;
      change((s) => (s.forecastAt = at.toISOString()));
      return true;
    },
  };

  // ---------- the forecast, on the same core model as the API ----------
  const DAY_MS = 86_400_000;
  function forecasts(asOf: string): ForecastsView {
    const cutoff = new Date(`${asOf}T00:00:00Z`);
    const month = monthOf(cutoff);
    const { start } = monthRange(month);
    const days = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const n = Math.round((cutoff.getTime() - start.getTime()) / DAY_MS);
    const daily = new Map<string, number[]>();
    for (const { event, cost } of inMonth(month)) {
      const t = new Date(event.timestamp).getTime();
      if (t >= cutoff.getTime()) continue;
      const series = daily.get(event.customer) ?? Array<number>(n).fill(0);
      series[Math.floor((t - start.getTime()) / DAY_MS)] += Number(cost.total);
      daily.set(event.customer, series);
    }
    const out: ForecastView[] = [];
    for (const c of n >= FORECAST.settings.min_day ? world.customers : []) {
      const plan = world.plans.find((p) => p.id === c.planId)!;
      const price = Number(plan.baseFee);
      const series = daily.get(c.id);
      if (!series || Number(plan.overageRate) !== 0 || !(price > 0)) continue;
      const agent = agentOf(c.agentId);
      const f = forecastWarning({ daily: series, price, days, kind: agent.kind });
      if (!f) continue;
      const status = capStatus(c.id);
      out.push({
        customerId: c.id,
        customerName: c.name,
        agentName: agent.name,
        agentKind: agent.kind,
        plan: plan.tier,
        price,
        spent: Math.round(f.spent * 100) / 100,
        projected: f.projected,
        loss: f.loss,
        trend: Math.round(f.trend * 100) / 100,
        score: f.score,
        threshold: f.threshold,
        since: f.since,
        day: n,
        days,
        daily: series.map((v) => Math.round(v * 1e6) / 1e6),
        decision: status.decision,
        watch: world.saved.watches[c.id] ?? null,
        ...(status.cap ? { cap: status.cap } : {}),
      });
    }
    out.sort((a, b) => b.loss - a.loss);
    return {
      asOf,
      month,
      model: { synthetic: true, ships: FORECAST.evaluation.ships, why: FORECAST.evaluation.why, lossFactor: FORECAST.settings.loss_factor },
      forecasts: out,
    };
  }
  const watchView = (id: string): WatchView => ({ customerId: id, amount: world.saved.watches[id] ?? null, passedAt: null });

  // ---------- the brake, on the same core math as the API ----------

  // In the demo the founder's app declared every lever. Nothing is called: a pull just takes.
  const DEMO_LEVER_URL = 'https://your-app.example/meter/levers';
  const spentOf = (customerId: string, cap: Cap | undefined) => {
    const mine = inMonth(monthOf(new Date())).filter((e) => e.event.customer === customerId);
    if (cap?.measure === 'events') return mine.length;
    return fromMicros(mine.reduce((s, e) => s + toMicros(e.cost.total), 0n));
  };
  const capView = (cap: Cap): CapView => {
    const t = capThresholds(cap);
    return { measure: cap.measure, limit: Number(cap.limit), goCheapAt: Number(cap.goCheapAt), handOffAt: Number(cap.handOffAt), goCheapFrom: t.goCheap, handOffFrom: t.handOff };
  };
  const capStatus = (customerId: string): CapStatusView => {
    const c = customerOf(customerId);
    const cap = world.saved.caps[customerId];
    const spent = cap ? spentOf(customerId, cap) : 0;
    const decision = capDecision(spent, cap);
    return { customerId, customerName: c.name, spent, decision, reason: decisionReason(decision, spent, cap), ...(cap ? { cap: capView(cap) } : {}) };
  };
  /** Records a change of state once, as the API does. */
  const evaluate = (s: Saved, customerId: string) => {
    const cap = s.caps[customerId];
    const spent = cap ? spentOf(customerId, cap) : 0;
    const to = capDecision(spent, cap);
    const from = s.decisions[customerId] ?? 'ok';
    if (from === to) return;
    s.decisions[customerId] = to;
    s.changes.push({ id: `change-${customerId}-${Date.now()}-${s.changes.length}`, customerId, from, to, spent, at: new Date().toISOString() });
  };
  const leverList = (): LeverListView => ({
    levers: LEVER_KEYS.map((key) => ({ key, url: DEMO_LEVER_URL, enabled: !world.saved.leversOff.includes(key), askFirst: ASK_FIRST[key], values: [...LEVERS[key]] })),
  });
  const lastDone = (customerId: string, lever: LeverKey) =>
    [...world.saved.pulls].reverse().find((p) => p.customerId === customerId && p.lever === lever && p.status === 'done');
  const leverState = (customerId: string) =>
    LEVER_KEYS.filter((k) => !world.saved.leversOff.includes(k)).map((key) => {
      const last = lastDone(customerId, key);
      return { key, value: last?.to ?? LEVERS[key][0], ...(last ? { pullId: last.id } : {}) };
    });
  const pullView = (p: Saved['pulls'][number]): LeverPullView => ({ ...p });

  const brake = {
    caps: async (): Promise<CapListView> => ({ caps: Object.keys(world.saved.caps).filter((id) => world.customers.some((c) => c.id === id)).map(capStatus) }),
    cap: async (id: string) => capStatus(id),
    async setCap(id: string, dto: SetCapDto) {
      customerOf(id);
      if (dto.hand_off_at < dto.go_cheap_at) throw refused('hand_off_at must be at least go_cheap_at');
      if (dto.measure === 'events' && !Number.isInteger(dto.limit)) throw refused('An events cap is a whole number');
      change((s) => {
        s.caps[id] = { measure: dto.measure, limit: dto.limit, goCheapAt: dto.go_cheap_at, handOffAt: dto.hand_off_at };
        evaluate(s, id);
      });
      return capStatus(id);
    },
    async removeCap(id: string) {
      customerOf(id);
      change((s) => {
        delete s.caps[id];
        evaluate(s, id);
      });
      return capStatus(id);
    },
    levers: async () => leverList(),
    async toggleLever(key: LeverKey, enabled: boolean) {
      change((s) => (s.leversOff = enabled ? s.leversOff.filter((k) => k !== key) : [...new Set([...s.leversOff, key])]));
      return leverList();
    },
    customerLevers: async (id: string): Promise<CustomerLeversView> => (customerOf(id), { customerId: id, levers: leverState(id) }),
    async pullLever(id: string, key: LeverKey, to: string) {
      customerOf(id);
      if (world.saved.leversOff.includes(key)) throw new ApiError(404, { message: 'That lever is switched off' });
      if (!(LEVERS[key] as readonly string[]).includes(to)) throw refused(`${key} takes ${LEVERS[key].join(' or ')}`);
      const from = lastDone(id, key)?.to ?? LEVERS[key][0];
      if (from === to) throw new ApiError(409, { message: `Already on ${to}` });
      const pull = { id: `pull-${id}-${key}-${Date.now()}`, customerId: id, lever: key, from, to, status: 'done' as const, createdAt: new Date().toISOString() };
      change((s) => s.pulls.push(pull));
      return pullView(pull);
    },
    async undoPull(pullId: string) {
      const pull = world.saved.pulls.find((p) => p.id === pullId);
      if (!pull) throw new ApiError(404, { message: 'No such lever pull' });
      if (pull.status !== 'done' || lastDone(pull.customerId, pull.lever)?.id !== pull.id) throw new ApiError(409, { message: 'That one cannot be undone now' });
      change((s) => (s.pulls.find((p) => p.id === pullId)!.status = 'undone'));
      return pullView({ ...pull, status: 'undone' });
    },
    settings: async (): Promise<SettingsView> => ({ brandName: DEMO_BRAND }),
    saveSettings: async (): Promise<SettingsView> => {
      throw refused('The demo keeps its brand');
    },
    forecasts: async (asOf: string) => forecasts(asOf),
    async setWatch(id: string, amount: number) {
      customerOf(id);
      change((s) => (s.watches[id] = amount));
      return watchView(id);
    },
    async removeWatch(id: string) {
      customerOf(id);
      change((s) => delete s.watches[id]);
      return watchView(id);
    },
    async buyerPreview(id: string): Promise<BuyerView> {
      const c = customerOf(id);
      const month = monthOf(new Date());
      const mine = inMonth(month)
        .filter((e) => e.event.customer === id && !e.event.cost_lines.some((l) => l.kind === 'setup'))
        .map((e) => e.event)
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      const plan = world.plans.find((p) => p.id === c.planId)!;
      const row = (e: DemoEvent) => ({ at: e.timestamp, outcome: e.outcome, durationMs: e.duration_ms });
      const count = (o: string) => mine.filter((e) => e.outcome === o).length;
      const units = mine.reduce((s, e) => s + Math.round((e.units ?? 0) * 100), 0) / 100;
      return {
        brandName: DEMO_BRAND,
        customerName: c.name,
        month,
        agentKind: agentOf(c.agentId).kind,
        handled: mine.length,
        booked: count('booked'),
        resolved: count('resolved'),
        failed: count('failed'),
        bill: { amount: margins(month).customers.find((m) => m.customerId === id)!.charged, planName: plan.name, includedUnits: plan.includedUnits, usedUnits: units },
        recent: mine.slice(0, 20).map(row),
        recentBooked: mine.filter((e) => e.outcome === 'booked').slice(0, 20).map(row),
      };
    },
    buyerLink: async (id: string): Promise<BuyerLinkView> =>
      (customerOf(id), world.saved.links[id] ? { customerId: id, live: true, createdAt: world.saved.links[id] } : { customerId: id, live: false }),
    async issueBuyerLink(id: string): Promise<BuyerLinkView> {
      customerOf(id);
      const at = new Date().toISOString();
      change((s) => (s.links[id] = at));
      return { customerId: id, live: true, createdAt: at, token: `demo-${id}` };
    },
    async revokeBuyerLink(id: string): Promise<BuyerLinkView> {
      customerOf(id);
      change((s) => delete s.links[id]);
      return { customerId: id, live: false };
    },
  };

  return {
    kind: 'browser',
    demo,
    ...brake,
    signIn: async () => undefined,
    margins: async (month) => margins(month),
    async createCustomer(dto) {
      const name = dto.name.trim();
      if (!name || !dto.pay || !DEMO_AGENTS.some((a) => a.slug === dto.agentId)) throw refused('A name, an agent and what they pay, please');
      const id = `added-${Date.now().toString(36)}`;
      change((s) => s.added.push({ id, name, agentId: dto.agentId!, pay: dto.pay as Pay, at: new Date().toISOString() }));
      const c = customerOf(id);
      return { id, name, agentId: c.agentId, plan: world.plans.find((p) => p.id === c.planId)!.tier, apiKey: `mtr_demo_${id}` };
    },
    async needs(month) {
      const m = margins(month);
      const { usage } = usageOf(month);
      const canReread = !world.saved.leversOff.includes('reread');
      const wants: Record<'loss' | 'setup', LeverKey[]> = { loss: ['model', 'pause'], setup: ['reread'] };
      const rows = [
        ...m.customers.filter((c) => c.losing).sort((a, b) => b.loss - a.loss),
        ...(canReread ? m.customers.filter((c) => !c.losing && c.setupCost > 0).sort((a, b) => b.setupCost - a.setupCost) : []),
      ];
      const needs: NeedView[] = rows
        .map((row) => {
          const c = customerOf(row.customerId);
          const pick = suggestPlan(
            { planId: c.planId, charged: row.charged, cost: row.cost },
            world.plans.filter((p) => p.agentId === c.agentId && !p.own),
            usage.get(c.id) ?? { units: '0', tokens: '0' },
          );
          return {
            ...row,
            agentKind: agentOf(c.agentId).kind,
            dismissalId: world.saved.dismissals.find((d) => d.customerId === c.id && d.month === month)?.id ?? null,
            nextPlan: planRef(world.saved.nextPlans[c.id]),
            suggestedPlan: pick ? { ...planRef(pick.plan.id)!, charged: pick.charged } : null,
            kind: (row.losing ? 'loss' : 'setup') as NeedView['kind'],
            decision: world.saved.decisions[c.id] ?? 'ok',
            levers: leverState(c.id).filter((l) => wants[row.losing ? 'loss' : 'setup'].includes(l.key)),
          };
        })
        // a setup need is done once its customer is re-read weekly and that is not undoable any more
        .filter((n) => n.kind === 'loss' || n.levers.some((l) => l.value === 'nightly' || l.pullId));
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
        changes: world.saved.changes
          .filter((x) => x.customerId === customerId && monthOf(new Date(x.at)) === month)
          .reverse()
          .map(({ customerId: _, ...x }) => x),
        pulls: world.saved.pulls
          .filter((x) => x.customerId === customerId && monthOf(new Date(x.createdAt)) === month)
          .reverse()
          .map(pullView),
      };
    },
    async sendTestEvent(customerId) {
      customerOf(customerId);
      change((s) => s.testEvents.push({ id: Date.now().toString(36), customerId, at: new Date().toISOString() }));
    },
    prices: async () =>
      world.prices
        .map(({ effectiveFromDate: _, ...p }) => p)
        .sort((a, b) => a.item.localeCompare(b.item) || b.effectiveFrom.localeCompare(a.effectiveFrom)),
    async addPrice(dto) {
      const effectiveFrom = new Date(dto.effectiveFrom ?? Date.now()).toISOString();
      if (world.prices.some((p) => p.item === dto.item && p.effectiveFrom === effectiveFrom)) {
        throw new ApiError(409, { message: `${dto.item} already has a price from that moment` });
      }
      const row = { id: `${dto.item}@${effectiveFrom}`, item: dto.item, unit: dto.unit, unitPrice: dto.unitPrice, effectiveFrom };
      change((s) => s.addedPrices.push({ ...row, addedAt: new Date().toISOString() }));
      return row;
    },
    costItems: async () => [...new Set(world.events.flatMap((e) => e.lines.map((l) => l.item)))].filter((i) => i !== TEST_ITEM).sort(),
    costMix: async () => null,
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
