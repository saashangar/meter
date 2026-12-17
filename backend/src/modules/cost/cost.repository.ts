import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { fromMicros, margin, monthRange, price, toMicros } from 'meter-core';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  agents,
  billingPlans,
  costLines,
  customers,
  prices,
  usageEvents,
} from '../drizzle/schema';
import { CreatePriceDto } from '../usage/dto/views.dto';
import { Plan } from '../usage/pricing';
import { costedEventView } from '../usage/views';

type PriceRow = typeof prices.$inferSelect;
const priceView = (row: PriceRow) => ({
  id: row.id,
  item: row.item,
  unit: row.unit,
  unitPrice: Number(row.unitPrice),
  effectiveFrom: row.effectiveFrom,
});

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class CostRepository {
  constructor(private readonly db: DrizzleService) {}

  // ========== Prices ==========
  async listPrices() {
    const rows = await this.db.conn
      .select()
      .from(prices)
      .orderBy(asc(prices.item), desc(prices.effectiveFrom));
    return rows.map(priceView);
  }

  /** Adds a price row. Rows are never changed, so costed lines keep theirs. */
  async addPrice(dto: CreatePriceDto) {
    try {
      const [row] = await this.db.conn
        .insert(prices)
        .values({
          item: dto.item,
          unit: dto.unit,
          unitPrice: dto.unitPrice.toFixed(9),
          effectiveFrom: dto.effectiveFrom
            ? new Date(dto.effectiveFrom)
            : new Date(),
        })
        .returning();
      return priceView(row);
    } catch (error: any) {
      if (error.code === UNIQUE_VIOLATION) {
        throw new ConflictException(
          `${dto.item} already has a price from that moment`,
        );
      }
      throw error;
    }
  }

  // ========== One event ==========
  async event(id: string) {
    const [row] = await this.db.conn
      .select({ event: usageEvents, agentId: customers.agentId })
      .from(usageEvents)
      .innerJoin(customers, eq(customers.id, usageEvents.customerId))
      .where(eq(usageEvents.id, id));
    if (!row) throw new NotFoundException('Event not found');
    const lines = await this.db.conn
      .select()
      .from(costLines)
      .where(eq(costLines.usageEventId, id));
    return {
      ...costedEventView(row.event, lines),
      customerId: row.event.customerId,
      agentId: row.agentId,
    };
  }

  // ========== Margins ==========
  /**
   * Per customer and per agent for one UTC month: the plan price of the
   * month's usage, the setup and running cost of its events, and what the
   * founder keeps. Summed from events at read time.
   */
  async margins(month: string) {
    const { start, end } = monthRange(month);
    const inMonth = and(
      gte(usageEvents.timestamp, start),
      lt(usageEvents.timestamp, end),
    );

    const people = await this.db.conn
      .select({
        customerId: customers.id,
        customerName: customers.name,
        createdAt: customers.createdAt,
        agentId: agents.id,
        agentName: agents.name,
        plan: billingPlans,
      })
      .from(customers)
      .innerJoin(agents, eq(agents.id, customers.agentId))
      .innerJoin(billingPlans, eq(billingPlans.id, customers.planId))
      .orderBy(asc(agents.name), asc(customers.name));

    const usage = await this.db.conn
      .select({
        customerId: usageEvents.customerId,
        units: sql<string>`coalesce(sum(${usageEvents.units}) filter (where ${usageEvents.eventType} <> 'TOKENS'), 0)`,
        tokens: sql<string>`coalesce(sum(${usageEvents.units}) filter (where ${usageEvents.eventType} = 'TOKENS'), 0)`,
      })
      .from(usageEvents)
      .where(inMonth)
      .groupBy(usageEvents.customerId);

    const costs = await this.db.conn
      .select({
        customerId: usageEvents.customerId,
        setup: sql<string>`coalesce(sum(${costLines.amount}) filter (where ${costLines.kind} = 'setup'), 0)`,
        running: sql<string>`coalesce(sum(${costLines.amount}) filter (where ${costLines.kind} = 'running'), 0)`,
      })
      .from(costLines)
      .innerJoin(usageEvents, eq(usageEvents.id, costLines.usageEventId))
      .where(inMonth)
      .groupBy(usageEvents.customerId);

    const usageOf = new Map(usage.map((u) => [u.customerId, u]));
    const costOf = new Map(costs.map((c) => [c.customerId, c]));

    // a customer counts in a month they existed in or sent events for
    const inScope = people.filter(
      (p) =>
        !p.createdAt ||
        p.createdAt < end ||
        usageOf.has(p.customerId) ||
        costOf.has(p.customerId),
    );
    const rows = inScope.map((p) => {
      const used = usageOf.get(p.customerId) ?? { units: '0', tokens: '0' };
      const cost = costOf.get(p.customerId) ?? { setup: '0', running: '0' };
      const charged = price(p.plan as unknown as Plan, used).totalAmount;
      const m = margin({ charged, setup: cost.setup, running: cost.running });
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

    const allAgents = await this.db.conn
      .select()
      .from(agents)
      .orderBy(asc(agents.name));
    const agentRows = allAgents.map((agent) => {
      const mine = rows.filter((r) => r.agentId === agent.id);
      const sum = (pick: (r: (typeof rows)[number]) => number) =>
        fromMicros(
          mine.reduce((total, r) => total + toMicros(pick(r)), BigInt(0)),
        );
      const setupCost = sum((r) => r.setupCost);
      const runningCost = sum((r) => r.runningCost);
      const m = margin({
        charged: sum((r) => r.charged),
        setup: setupCost,
        running: runningCost,
      });
      return {
        agentId: agent.id,
        agentName: agent.name,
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

    const losing = rows
      .filter((r) => r.losing)
      .sort((a, b) => b.loss - a.loss)
      .map((r) => ({
        customerId: r.customerId,
        customerName: r.customerName,
        agentName: r.agentName,
        loss: r.loss,
      }));

    return { month, customers: rows, agents: agentRows, losing };
  }
}
