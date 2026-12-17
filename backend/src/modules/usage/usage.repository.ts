import { Injectable, NotFoundException } from '@nestjs/common';
import {
  and,
  asc,
  between,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  sql,
} from 'drizzle-orm';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  billingPlans,
  costLines,
  customers,
  customerUsageSummaries,
  prices,
  reports,
  usageEvents,
} from '../drizzle/schema';
import {
  CreateUsageEventDto,
  ReportRequestEntity,
  ReportStatusEntity,
  UsageQuery,
} from './dto/index.dto';
import { Plan, price } from './pricing';

export type NewCostLine = Omit<
  typeof costLines.$inferInsert,
  'id' | 'usageEventId'
>;

@Injectable()
export class UsageRepository {
  constructor(private readonly db: DrizzleService) {}

  async ping(): Promise<boolean> {
    try {
      const result = await this.db.conn.execute<{ one: number }>(
        sql`SELECT 1 as one`,
      );
      return result.rows[0]?.one === 1;
    } catch (error) {
      console.error('Database ping failed:', error);
      return false;
    }
  }

  // ========== Usage Events ==========
  /**
   * Records an event and its cost lines in one transaction. A replayed
   * event_id changes nothing and returns what was first recorded, lines
   * included. Nothing per customer is updated, so concurrent ingest for one
   * customer never queues on a row lock.
   */
  async createUsageEvent(
    customerId: string,
    dto: CreateUsageEventDto,
    at: Date,
    lines: NewCostLine[],
  ) {
    return await this.db.conn.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(usageEvents)
        .values({
          customerId,
          eventId: dto.event_id,
          eventType: dto.eventType,
          units: (dto.units ?? 0).toString(),
          outcome: dto.outcome ?? 'none',
          timestamp: at,
          durationMs: dto.duration_ms ?? null,
          traceId: dto.trace_id ?? null,
          // drizzle's insert types drop nullable columns with strictNullChecks off
        } as any)
        .onConflictDoNothing({
          target: [usageEvents.customerId, usageEvents.eventId],
        })
        .returning();

      if (!inserted) {
        // the first write has committed: a conflicting insert waits for it
        const [existing] = await tx
          .select()
          .from(usageEvents)
          .where(
            and(
              eq(usageEvents.customerId, customerId),
              eq(usageEvents.eventId, dto.event_id),
            ),
          );
        const recorded = await tx
          .select()
          .from(costLines)
          .where(eq(costLines.usageEventId, existing.id));
        return { event: existing, lines: recorded, duplicate: true };
      }

      const recorded = lines.length
        ? await tx
            .insert(costLines)
            .values(
              lines.map((line) => ({
                ...line,
                usageEventId: inserted.id,
              })) as any,
            )
            .returning()
        : [];
      return { event: inserted, lines: recorded, duplicate: false };
    });
  }

  /** Price rows for these items that took effect at or before `at`. */
  findPricesUpTo(items: string[], at: Date) {
    if (!items.length) return Promise.resolve([]);
    return this.db.conn
      .select()
      .from(prices)
      .where(and(inArray(prices.item, items), lte(prices.effectiveFrom, at)));
  }

  /** Units and tokens of the open period, summed from its events. */
  async openTotals(customerId: string) {
    const [totals] = await this.db.conn
      .select({
        units: sql<string>`coalesce(sum(${usageEvents.units}) filter (where ${usageEvents.eventType} <> 'TOKENS'), 0)`,
        tokens: sql<string>`coalesce(sum(${usageEvents.units}) filter (where ${usageEvents.eventType} = 'TOKENS'), 0)`,
      })
      .from(usageEvents)
      .where(
        and(
          eq(usageEvents.customerId, customerId),
          isNull(usageEvents.invoiceId),
        ),
      );
    return totals;
  }

  async findUsageEvents(query: UsageQuery & { customerId: string }) {
    const conditions = [];

    conditions.push(eq(usageEvents.customerId, query.customerId));

    if (query.eventType) {
      conditions.push(eq(usageEvents.eventType, query.eventType));
    }

    if (query.startDate && query.endDate) {
      conditions.push(
        between(
          usageEvents.timestamp,
          new Date(query.startDate),
          new Date(query.endDate),
        ),
      );
    } else if (query.startDate) {
      conditions.push(gte(usageEvents.timestamp, new Date(query.startDate)));
    } else if (query.endDate) {
      conditions.push(lte(usageEvents.timestamp, new Date(query.endDate)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    return await this.db.conn
      .select()
      .from(usageEvents)
      .where(whereClause)
      .offset(query.offset ?? 0)
      .limit(query.limit ?? 10)
      .orderBy(asc(usageEvents.timestamp));
  }

  // ========== User Usage Summary ==========
  /** Every event in a range, for report files. */
  async findReportEvents(customerId: string, start: Date, end: Date) {
    return await this.db.conn
      .select()
      .from(usageEvents)
      .where(
        and(
          eq(usageEvents.customerId, customerId),
          between(usageEvents.timestamp, start, end),
        ),
      )
      .orderBy(asc(usageEvents.timestamp));
  }

  async getCustomerUsageSummary(customerId: string) {
    const [row] = await this.db.conn
      .select({
        summary: customerUsageSummaries,
        name: customers.name,
        plan: billingPlans,
      })
      .from(customerUsageSummaries)
      .innerJoin(customers, eq(customers.id, customerUsageSummaries.customerId))
      .innerJoin(billingPlans, eq(billingPlans.id, customers.planId))
      .where(eq(customerUsageSummaries.customerId, customerId));
    if (!row) {
      throw new NotFoundException('Customer not found');
    }
    const report = await this.db.conn.query.reports.findFirst({
      where: eq(reports.customerId, customerId),
    });
    const totals = await this.openTotals(customerId);
    const plan = row.plan;

    return {
      customerId,
      customerName: row.name,
      currentPeriodStart: row.summary.currentPeriodStart,
      currentPeriodEnd: row.summary.currentPeriodEnd,
      totalUnits: Number(totals.units),
      totalTokens: Number(totals.tokens),
      currentBillingPlan: plan.tier,
      includedUnits: plan.includedUnits || 0,
      overageRate: Number(plan.overageRate) || 0,
      includedTokens: plan.includedTokens,
      tokenOveragePerMillion: Number(plan.tokenOveragePerMillion),
      ...price(plan as Plan, totals),
      jobId: report?.id,
    };
  }

  /**
   * Deletes the open period's events and their cost lines. Billed events,
   * invoices, reports and the period dates stay.
   */
  async resetUsageSummary(customerId: string) {
    return await this.db.conn.transaction(async (tx) => {
      // same row lock as closing a period, so the two cannot interleave
      const [summary] = await tx
        .select()
        .from(customerUsageSummaries)
        .where(eq(customerUsageSummaries.customerId, customerId))
        .for('update');
      if (!summary) {
        throw new NotFoundException('Customer not found');
      }
      const deleted = await tx
        .delete(usageEvents)
        .where(
          and(
            eq(usageEvents.customerId, customerId),
            isNull(usageEvents.invoiceId),
          ),
        )
        .returning({ id: usageEvents.id });
      return { deleted: deleted.length };
    });
  }

  // ========== Reports ==========
  async createReportJob(dto: ReportRequestEntity & { customerId: string }) {
    const [report] = await this.db.conn
      .insert(reports)
      .values(dto as any)
      .returning();

    return report;
  }

  async getReportStatus(id: string) {
    const report = await this.db.conn.query.reports.findFirst({
      where: eq(reports.id, id),
    });

    if (!report) {
      throw new NotFoundException('Report not found');
    }

    return report;
  }

  async updateReportStatus(dto: ReportStatusEntity) {
    const [item] = await this.db.conn
      .update(reports)
      .set({
        ...dto,
        completedAt:
          dto.status === 'COMPLETED' || dto.status === 'FAILED'
            ? new Date()
            : undefined,
      })
      .where(eq(reports.id, dto.id))
      .returning();

    return item;
  }
}
