import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import {
  monthMargins,
  monthRange,
  type MarginPerson,
  TEST_EVENT_PREFIX,
  TEST_ITEM,
} from 'meter-core';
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
const DAY_MS = 86_400_000;
const MIX_DAYS = 30;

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

  // ========== What gets consumed ==========
  items() {
    return this.db.conn
      .selectDistinct({ item: costLines.item })
      .from(costLines)
      .where(ne(costLines.item, TEST_ITEM))
      .orderBy(asc(costLines.item));
  }

  async mix(agentId: string) {
    const now = new Date();
    const recent = and(
      eq(customers.agentId, agentId),
      gte(usageEvents.timestamp, new Date(now.getTime() - MIX_DAYS * DAY_MS)),
      lt(usageEvents.timestamp, now),
      // a test event is not use: it must not count as a customer served
      sql`not starts_with(${usageEvents.eventId}, ${TEST_EVENT_PREFIX})`,
    );
    // setup work makes the agent ready: its events serve nobody
    const serving = sql`exists (select 1 from ${costLines} where ${costLines.usageEventId} = ${usageEvents.id} and ${costLines.kind} = 'running')`;
    const [totals] = await this.db.conn
      .select({
        units: sql<string>`coalesce(sum(${usageEvents.units}), 0)`,
        customers: sql<string>`count(distinct ${usageEvents.customerId})`,
      })
      .from(usageEvents)
      .innerJoin(customers, eq(customers.id, usageEvents.customerId))
      .where(and(recent, sql`${usageEvents.eventType} <> 'TOKENS'`, serving));
    const lines = await this.db.conn
      .select({
        item: costLines.item,
        kind: costLines.kind,
        quantity: sql<string>`coalesce(sum(${costLines.units}) filter (where ${costLines.priceId} is not null), 0)`,
        amount: sql<string>`coalesce(sum(${costLines.amount}) filter (where ${costLines.priceId} is null), 0)`,
      })
      .from(costLines)
      .innerJoin(usageEvents, eq(usageEvents.id, costLines.usageEventId))
      .innerJoin(customers, eq(customers.id, usageEvents.customerId))
      .where(recent)
      .groupBy(costLines.item, costLines.kind)
      .orderBy(asc(costLines.item));
    return {
      units: Number(totals.units),
      customers: Number(totals.customers),
      lines: lines.map((l) => ({
        item: l.item,
        kind: l.kind,
        quantity: Number(l.quantity),
        amount: Number(l.amount),
      })),
    };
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

    const allAgents = await this.db.conn
      .select()
      .from(agents)
      .orderBy(asc(agents.name));

    // the same function the in-browser demo runs
    return monthMargins({
      month,
      end,
      people: people.map((p) => ({
        ...p,
        plan: p.plan as unknown as MarginPerson['plan'],
      })),
      usage: new Map(usage.map((u) => [u.customerId, u])),
      costs: new Map(costs.map((c) => [c.customerId, c])),
      agents: allAgents.map((a) => ({
        agentId: a.id,
        agentName: a.name,
        kind: a.kind,
      })),
    });
  }
}
