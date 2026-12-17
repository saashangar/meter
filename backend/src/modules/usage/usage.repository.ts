import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, between, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  billingPlans,
  reports,
  usageEvents,
  customerUsageSummaries,
} from '../drizzle/schema';
import {
  CreateUsageEventDto,
  ReportRequestEntity,
  ReportStatusEntity,
  UsageQuery,
} from './dto/index.dto';
import { getNextPeriodEndDate } from './period';
import { price } from './pricing';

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
   * Records an event and adds it to the running total in one transaction.
   * A replayed event_id changes nothing.
   */
  async createUsageEvent(customerId: string, dto: CreateUsageEventDto) {
    return await this.db.conn.transaction(async (tx) => {
      const now = new Date();
      await tx
        .insert(customerUsageSummaries)
        .values({
          customerId,
          totalUnits: '0',
          currentPeriodStart: now,
          currentPeriodEnd: getNextPeriodEndDate(now),
        })
        .onConflictDoNothing();

      const [inserted] = await tx
        .insert(usageEvents)
        .values({
          customerId,
          eventId: dto.event_id,
          eventType: dto.eventType,
          units: dto.units.toString(),
          metadata: dto.metadata,
          serviceId: dto.serviceId,
          // drizzle's insert types are unreliable with strictNullChecks off
        } as any)
        .onConflictDoNothing({
          target: [usageEvents.customerId, usageEvents.eventId],
        })
        .returning();

      if (!inserted) {
        const [existing] = await tx
          .select()
          .from(usageEvents)
          .where(
            and(
              eq(usageEvents.customerId, customerId),
              eq(usageEvents.eventId, dto.event_id),
            ),
          );
        return { ...existing, duplicate: true };
      }

      // tokens are priced per million and totalled apart from other units
      const column =
        inserted.eventType === 'TOKENS'
          ? customerUsageSummaries.totalTokens
          : customerUsageSummaries.totalUnits;
      await tx
        .update(customerUsageSummaries)
        .set({
          [inserted.eventType === 'TOKENS' ? 'totalTokens' : 'totalUnits']:
            sql`${column} + ${inserted.units}`,
        })
        .where(eq(customerUsageSummaries.customerId, customerId));

      return { ...inserted, duplicate: false };
    });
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
    const summary = await this.db.conn.query.customerUsageSummaries.findFirst({
      where: eq(customerUsageSummaries.customerId, customerId),
      with: {
        customer: { columns: { plan: true, name: true } },
      },
    });
    const report = await this.db.conn.query.reports.findFirst({
      where: eq(reports.customerId, customerId),
    });

    if (!summary) {
      throw new Error('User usage summary not found');
    }

    const billingPlan = await this.db.conn.query.billingPlans.findFirst({
      where: eq(billingPlans.tier, summary.customer.plan),
    });

    if (!billingPlan) {
      throw new Error('Billing plan not found');
    }

    const totals = price(billingPlan, {
      units: summary.totalUnits,
      tokens: summary.totalTokens,
    });

    return {
      customerId: summary.customerId,
      customerName: summary.customer.name,
      currentPeriodStart: summary.currentPeriodStart,
      currentPeriodEnd: summary.currentPeriodEnd,
      totalUnits: Number(summary.totalUnits),
      totalTokens: Number(summary.totalTokens),
      currentBillingPlan: summary.customer.plan as any,
      includedUnits: billingPlan.includedUnits || 0,
      overageRate: Number(billingPlan.overageRate) || 0,
      includedTokens: billingPlan.includedTokens,
      tokenOveragePerMillion: Number(billingPlan.tokenOveragePerMillion),
      ...totals,
      jobId: report?.id,
    };
  }

  /**
   * Deletes the open period's events and zeroes its totals. Billed events,
   * invoices, reports and the period dates stay.
   */
  async resetUsageSummary(customerId: string) {
    await this.db.conn.transaction(async (tx) => {
      // same row lock as closing a period, so the two cannot interleave
      const [summary] = await tx
        .select()
        .from(customerUsageSummaries)
        .where(eq(customerUsageSummaries.customerId, customerId))
        .for('update');
      if (!summary) {
        throw new NotFoundException('Customer not found');
      }

      await tx
        .delete(usageEvents)
        .where(
          and(
            eq(usageEvents.customerId, customerId),
            isNull(usageEvents.invoiceId),
          ),
        );

      await tx
        .update(customerUsageSummaries)
        .set({ totalUnits: '0', totalTokens: '0' } as any)
        .where(eq(customerUsageSummaries.customerId, customerId));
    });
  }

  // ========== Reports ==========
  async createReportJob(dto: ReportRequestEntity & { customerId: string }) {
    const [report] = await this.db.conn.insert(reports).values(dto as any).returning();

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
