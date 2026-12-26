import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import {
  fromCents,
  margin,
  monthRange,
  suggestPlan,
  toCents,
  toMicros,
  fromMicros,
} from 'meter-core';
import { BrakeRepository } from '../brake/brake.repository';
import { LeversService } from '../brake/levers.service';
import { CostRepository } from '../cost/cost.repository';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  agents,
  billingPlans,
  costLines,
  customers,
  customerUsageSummaries,
  needDismissals,
  providerBills,
  usageEvents,
} from '../drizzle/schema';
import { Plan } from '../usage/pricing';
import { costedEventView } from '../usage/views';

type PlanRow = typeof billingPlans.$inferSelect;
const planRef = (plan: PlanRow | null | undefined) =>
  plan ? { id: plan.id, tier: plan.tier, name: plan.name } : null;

@Injectable()
export class ConsoleRepository {
  constructor(
    private readonly db: DrizzleService,
    private readonly cost: CostRepository,
    private readonly brake: BrakeRepository,
    private readonly levers: LeversService,
  ) {}

  // ========== The receipt ==========
  /** The latest events across every agent, each with its cost total. */
  async feed(limit: number) {
    const rows = await this.db.conn
      .select({
        id: usageEvents.id,
        customerId: customers.id,
        customerName: customers.name,
        agentId: agents.id,
        agentName: agents.name,
        agentKind: agents.kind,
        outcome: usageEvents.outcome,
        timestamp: usageEvents.timestamp,
        cost: sql<string>`coalesce((select sum(${costLines.amount}) from ${costLines} where ${costLines.usageEventId} = ${usageEvents.id}), 0)`,
      })
      .from(usageEvents)
      .innerJoin(customers, eq(customers.id, usageEvents.customerId))
      .innerJoin(agents, eq(agents.id, customers.agentId))
      .orderBy(desc(usageEvents.timestamp), desc(usageEvents.id))
      .limit(limit);
    return rows.map((r) => ({ ...r, cost: Number(r.cost) }));
  }

  // ========== Needs you ==========
  /**
   * Customers losing money this month, biggest loss first, with whether they
   * were left for now, a plan change already waiting, and another plan of
   * the same agent that would cover more of what they cost. Then customers
   * whose setup work could run less often, when the app declared that lever.
   * Each carries where its cap stands and its switched-on levers.
   */
  async needs(month: string) {
    const margins = await this.cost.margins(month);
    const declared = (await this.levers.list()).levers.filter((l) => l.enabled);
    const canReread = declared.some((l) => l.key === 'reread');
    const loss = margins.customers
      .filter((c) => c.losing)
      .sort((a, b) => b.loss - a.loss);
    const setup = canReread
      ? margins.customers
          .filter((c) => !c.losing && c.setupCost > 0)
          .sort((a, b) => b.setupCost - a.setupCost)
      : [];
    const losing = [...loss, ...setup];
    if (!losing.length) return { month, needs: [] };

    const ids = losing.map((c) => c.customerId);
    const people = await this.db.conn
      .select({
        id: customers.id,
        nextPlanId: customers.nextPlanId,
        planId: customers.planId,
        kind: agents.kind,
      })
      .from(customers)
      .innerJoin(agents, eq(agents.id, customers.agentId))
      .where(inArray(customers.id, ids));
    const dismissed = await this.db.conn
      .select()
      .from(needDismissals)
      .where(
        and(
          inArray(needDismissals.customerId, ids),
          eq(needDismissals.month, month),
        ),
      );
    const plans = await this.db.conn
      .select()
      .from(billingPlans)
      .where(
        inArray(billingPlans.agentId, [
          ...new Set(losing.map((c) => c.agentId)),
        ]),
      );
    const usage = await this.monthUsage(ids, month);

    const needs = losing.map((row) => {
      const person = people.find((p) => p.id === row.customerId)!;
      const used = usage.get(row.customerId) ?? { units: '0', tokens: '0' };
      const pick = suggestPlan(
        { planId: person.planId, charged: row.charged, cost: row.cost },
        // a plan made for one customer is never offered to another
        plans.filter(
          (p) => p.agentId === row.agentId && p.isActive !== false,
        ) as unknown as (Plan &
          PlanRow)[],
        used,
      );
      return {
        ...row,
        kind: (row.losing ? 'loss' : 'setup') as 'loss' | 'setup',
        agentKind: person.kind,
        dismissalId:
          dismissed.find((d) => d.customerId === row.customerId)?.id ?? null,
        nextPlan: planRef(plans.find((p) => p.id === person.nextPlanId)),
        suggestedPlan: pick
          ? { ...planRef(pick.plan)!, charged: pick.charged }
          : null,
      };
    });
    // the brake's side of each need: where the cap stands, and what can be pulled
    const wants = { loss: ['model', 'pause'], setup: ['reread'] };
    const withBrake = [];
    for (const need of needs) {
      const state = (await this.levers.state(need.customerId)).levers;
      const levers = state.filter((l) => wants[need.kind].includes(l.key));
      // a setup need is done once its customer is re-read weekly
      if (
        need.kind === 'setup' &&
        !levers.some((l) => l.value === 'nightly') &&
        !levers.some((l) => l.pullId)
      )
        continue;
      withBrake.push({
        ...need,
        decision: await this.brake.decisionOf(need.customerId),
        levers,
      });
    }
    return { month, needs: withBrake };
  }

  private async monthUsage(customerIds: string[], month: string) {
    const { start, end } = monthRange(month);
    const rows = await this.db.conn
      .select({
        customerId: usageEvents.customerId,
        units: sql<string>`coalesce(sum(${usageEvents.units}) filter (where ${usageEvents.eventType} <> 'TOKENS'), 0)`,
        tokens: sql<string>`coalesce(sum(${usageEvents.units}) filter (where ${usageEvents.eventType} = 'TOKENS'), 0)`,
      })
      .from(usageEvents)
      .where(
        and(
          inArray(usageEvents.customerId, customerIds),
          gte(usageEvents.timestamp, start),
          lt(usageEvents.timestamp, end),
        ),
      )
      .groupBy(usageEvents.customerId);
    return new Map(rows.map((r) => [r.customerId, r]));
  }

  /** Leave a customer out of Needs you for a month. Saying it twice is one dismissal. */
  async dismiss(customerId: string, month: string) {
    await this.customer(customerId);
    await this.db.conn
      .insert(needDismissals)
      .values({ customerId, month })
      .onConflictDoNothing();
    const [row] = await this.db.conn
      .select({
        id: needDismissals.id,
        customerId: needDismissals.customerId,
        month: needDismissals.month,
      })
      .from(needDismissals)
      .where(
        and(
          eq(needDismissals.customerId, customerId),
          eq(needDismissals.month, month),
        ),
      );
    return row;
  }

  async undismiss(id: string) {
    const gone = await this.db.conn
      .delete(needDismissals)
      .where(eq(needDismissals.id, id))
      .returning({ id: needDismissals.id });
    return { id, deleted: gone.length > 0 };
  }

  // ========== Plan changes ==========
  /** The plan waits for the next period, so the open one is never repriced. */
  async changePlan(customerId: string, planId: string | null) {
    const person = await this.customer(customerId);
    if (planId) {
      const [plan] = await this.db.conn
        .select()
        .from(billingPlans)
        .where(eq(billingPlans.id, planId));
      if (!plan || plan.agentId !== person.agentId) {
        throw new UnprocessableEntityException(
          "Pick one of this customer's agent's plans",
        );
      }
      if (plan.id === person.planId) {
        throw new UnprocessableEntityException(
          'The customer is already on that plan',
        );
      }
    }
    await this.db.conn
      .update(customers)
      .set({ nextPlanId: planId } as any)
      .where(eq(customers.id, customerId));
    return this.planChange(customerId);
  }

  async planChange(customerId: string) {
    const person = await this.customer(customerId);
    const [period] = await this.db.conn
      .select()
      .from(customerUsageSummaries)
      .where(eq(customerUsageSummaries.customerId, customerId));
    const plans = await this.db.conn
      .select()
      .from(billingPlans)
      .where(eq(billingPlans.agentId, person.agentId));
    return {
      customerId,
      currentPlan: planRef(plans.find((p) => p.id === person.planId))!,
      nextPlan: planRef(plans.find((p) => p.id === person.nextPlanId)),
      startsAt: new Date(period.currentPeriodEnd.getTime() + 1),
    };
  }

  // ========== A customer's month ==========
  async timeline(customerId: string, month: string) {
    const person = await this.customer(customerId);
    const margins = await this.cost.margins(month);
    const [agent] = await this.db.conn
      .select()
      .from(agents)
      .where(eq(agents.id, person.agentId));
    const plans = await this.db.conn
      .select()
      .from(billingPlans)
      .where(eq(billingPlans.agentId, person.agentId));
    const figures = margins.customers.find(
      (c) => c.customerId === customerId,
    ) ??
      // created after the month, with nothing in it
      {
        customerId,
        customerName: person.name,
        agentId: agent.id,
        agentName: agent.name,
        plan: plans.find((p) => p.id === person.planId)!.tier,
        charged: 0,
        setupCost: 0,
        runningCost: 0,
        ...margin({ charged: 0, setup: 0, running: 0 }),
      };

    const { start, end } = monthRange(month);
    const events = await this.db.conn
      .select()
      .from(usageEvents)
      .where(
        and(
          eq(usageEvents.customerId, customerId),
          gte(usageEvents.timestamp, start),
          lt(usageEvents.timestamp, end),
        ),
      )
      .orderBy(desc(usageEvents.timestamp), desc(usageEvents.id))
      .limit(200);
    const lines = events.length
      ? await this.db.conn
          .select()
          .from(costLines)
          .where(
            inArray(
              costLines.usageEventId,
              events.map((e) => e.id),
            ),
          )
      : [];

    return {
      ...figures,
      month,
      agentKind: agent.kind,
      currentPlan: planRef(plans.find((p) => p.id === person.planId))!,
      nextPlan: planRef(plans.find((p) => p.id === person.nextPlanId)),
      events: events.map((e) =>
        costedEventView(
          e,
          lines.filter((l) => l.usageEventId === e.id),
        ),
      ),
      ...(await this.brakeMoments(customerId, month)),
    };
  }

  /** Cap changes and lever pulls in the month, newest first, for the timeline. */
  private async brakeMoments(customerId: string, month: string) {
    const { start, end } = monthRange(month);
    const changes = await this.brake.changes(customerId, start, end);
    const pulls = (await this.levers.pulls(customerId, start)).filter(
      (p) => p.createdAt < end,
    );
    return {
      changes: changes.map((c) => ({
        id: c.id,
        from: c.from,
        to: c.to,
        spent: Number(c.spent),
        at: c.at,
      })),
      pulls: pulls.map((p) => ({
        id: p.id,
        customerId: p.customerId,
        lever: p.lever,
        from: p.from,
        to: p.to,
        status: p.status,
        createdAt: p.createdAt,
        ...(p.error ? { error: p.error } : {}),
      })),
    };
  }

  // ========== The provider bill ==========
  async billCheck(month: string) {
    const { start, end } = monthRange(month);
    const [ours] = await this.db.conn
      .select({ total: sql<string>`coalesce(sum(${costLines.amount}), 0)` })
      .from(costLines)
      .innerJoin(usageEvents, eq(usageEvents.id, costLines.usageEventId))
      .where(
        and(gte(usageEvents.timestamp, start), lt(usageEvents.timestamp, end)),
      );
    const [entered] = await this.db.conn
      .select()
      .from(providerBills)
      .where(eq(providerBills.month, month));
    const meter = fromMicros(toMicros(ours.total));
    if (!entered)
      return {
        month,
        bill: null,
        meter,
        gap: null,
        gapShare: null,
        match: null,
      };
    const bill = fromCents(toCents(entered.amount));
    const gap = fromMicros(toMicros(ours.total) - toMicros(entered.amount));
    const gapShare = Math.round((Math.abs(gap) / bill) * 10_000) / 10_000;
    return { month, bill, meter, gap, gapShare, match: gapShare < 0.01 };
  }

  async enterBill(month: string, amount: number) {
    monthRange(month);
    await this.db.conn
      .insert(providerBills)
      .values({ month, amount: amount.toFixed(2) })
      .onConflictDoUpdate({
        target: providerBills.month,
        set: { amount: amount.toFixed(2), updatedAt: new Date() } as any,
      });
    return this.billCheck(month);
  }

  private async customer(id: string) {
    const [row] = await this.db.conn
      .select()
      .from(customers)
      .where(eq(customers.id, id));
    if (!row) throw new NotFoundException('Customer not found');
    return row;
  }
}
