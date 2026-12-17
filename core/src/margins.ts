import { fromMicros, toMicros } from './money';
import { margin } from './cost';
import { price, type Plan, type Usage } from './plan';

// A month's margins, per customer and per agent. The API runs this over rows
// from Postgres; the in-browser demo runs it over its own store. One function,
// so the two can't disagree.

export interface MarginPerson {
  customerId: string;
  customerName: string;
  agentId: string;
  agentName: string;
  plan: Plan & { tier: string };
  /** null for rows older than the column */
  createdAt?: Date | string | null;
}

export interface MarginAgent<K extends string = string> {
  agentId: string;
  agentName: string;
  kind: K;
}

export interface CostSplit {
  setup: string | number;
  running: string | number;
}

export interface MonthMarginsInput<K extends string = string> {
  month: string;
  /** First moment after the month */
  end: Date;
  people: readonly MarginPerson[];
  /** The month's billable usage per customer */
  usage: ReadonlyMap<string, Usage>;
  /** The month's cost lines per customer, split by kind */
  costs: ReadonlyMap<string, CostSplit>;
  agents: readonly MarginAgent<K>[];
}

export interface CustomerMargin {
  customerId: string;
  customerName: string;
  agentId: string;
  agentName: string;
  plan: string;
  charged: number;
  setupCost: number;
  runningCost: number;
  cost: number;
  keep: number;
  losing: boolean;
  loss: number;
  setupPaidBack: boolean;
}

export interface AgentMargin<K extends string = string> {
  agentId: string;
  agentName: string;
  kind: K;
  customers: number;
  charged: number;
  setupCost: number;
  runningCost: number;
  cost: number;
  keep: number;
  losing: boolean;
  loss: number;
  setupPaidBack: boolean;
}

export const NO_USAGE: Usage = { units: '0', tokens: '0' };

export function monthMargins<K extends string>(input: MonthMarginsInput<K>) {
  const { people, usage, costs, end } = input;
  // a customer counts in a month they existed in or sent events for
  const inScope = people.filter(
    (p) => !p.createdAt || new Date(p.createdAt) < end || usage.has(p.customerId) || costs.has(p.customerId),
  );
  const customers: CustomerMargin[] = inScope.map((p) => {
    const used = usage.get(p.customerId) ?? NO_USAGE;
    const cost = costs.get(p.customerId) ?? { setup: '0', running: '0' };
    const m = margin({ charged: price(p.plan, used).totalAmount, setup: cost.setup, running: cost.running });
    return {
      customerId: p.customerId,
      customerName: p.customerName,
      agentId: p.agentId,
      agentName: p.agentName,
      plan: p.plan.tier,
      charged: m.charged,
      setupCost: Number(cost.setup),
      runningCost: Number(cost.running),
      cost: m.cost,
      keep: m.keep,
      losing: m.losing,
      loss: m.loss,
      setupPaidBack: m.setupPaidBack,
    };
  });

  const agents: AgentMargin<K>[] = input.agents.map((agent) => {
    const mine = customers.filter((r) => r.agentId === agent.agentId);
    const sum = (pick: (r: CustomerMargin) => number) =>
      fromMicros(mine.reduce((total, r) => total + toMicros(pick(r)), 0n));
    const setupCost = sum((r) => r.setupCost);
    const runningCost = sum((r) => r.runningCost);
    const m = margin({ charged: sum((r) => r.charged), setup: setupCost, running: runningCost });
    return {
      agentId: agent.agentId,
      agentName: agent.agentName,
      kind: agent.kind,
      customers: mine.length,
      charged: m.charged,
      setupCost,
      runningCost,
      cost: m.cost,
      keep: m.keep,
      losing: m.losing,
      loss: m.loss,
      setupPaidBack: m.setupPaidBack,
    };
  });

  const losing = customers
    .filter((r) => r.losing)
    .sort((a, b) => b.loss - a.loss)
    .map((r) => ({ customerId: r.customerId, customerName: r.customerName, agentName: r.agentName, loss: r.loss }));

  return { month: input.month, customers, agents, losing };
}

/**
 * Another plan of the same agent for a customer losing money: the cheapest
 * that would cover what they cost on this month's usage, else the one that
 * covers the most. Only plans that would charge more than now count.
 */
export function suggestPlan<P extends Plan & { id: string }>(
  current: { planId: string; charged: number; cost: number },
  plans: readonly P[],
  used: Usage,
): { plan: P; charged: number } | null {
  const options = plans
    .filter((p) => p.id !== current.planId)
    .map((plan) => ({ plan, charged: price(plan, used).totalAmount }))
    .filter((o) => o.charged > current.charged)
    .sort((a, b) => a.charged - b.charged);
  return options.find((o) => o.charged >= current.cost) ?? options[options.length - 1] ?? null;
}
