import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  billingPlans,
  customers,
  customerUsageSummaries,
  invoiceLines,
  invoices,
  usageEvents,
} from '../drizzle/schema';
import { getFollowingPeriod, getNextPeriodEndDate } from './period';
import { fromCents, toCents } from 'meter-core';
import { InvoiceLine, Plan, price } from './pricing';

/** Units and tokens of a set of events, exact to the stored 2 decimals. */
function totalsOf(events: { eventType: string; units: string }[]) {
  let units = BigInt(0);
  let tokens = BigInt(0);
  for (const event of events) {
    if (event.eventType === 'TOKENS') tokens += toCents(event.units);
    else units += toCents(event.units);
  }
  return {
    units: fromCents(units).toFixed(2),
    tokens: fromCents(tokens).toFixed(0),
  };
}

@Injectable()
export class InvoiceRepository {
  constructor(private readonly db: DrizzleService) {}

  /**
   * Closes the open period in one transaction: claim the period's events
   * into a PENDING invoice, total them from the claimed rows, and start a new
   * period. An event still being written when the claim runs is not visible
   * to it, so it stays open for the next period instead of falling between.
   */
  async closePeriod(customerId: string) {
    return await this.db.conn.transaction(async (tx) => {
      const [summary] = await tx
        .select()
        .from(customerUsageSummaries)
        .where(eq(customerUsageSummaries.customerId, customerId))
        .for('update');
      const [row] = await tx
        .select({ plan: billingPlans })
        .from(customers)
        .innerJoin(billingPlans, eq(billingPlans.id, customers.planId))
        .where(eq(customers.id, customerId));
      if (!summary || !row) {
        throw new NotFoundException('Customer not found');
      }
      const plan = row.plan as unknown as Plan;
      // taken from the start, so a wrong stored end date is not carried over
      const periodEnd = getNextPeriodEndDate(summary.currentPeriodStart);
      const next = getFollowingPeriod(periodEnd);

      const [invoice] = await tx
        .insert(invoices)
        .values({
          customerId,
          periodStart: summary.currentPeriodStart,
          periodEnd,
          totalUnits: '0',
          totalTokens: '0',
          plan,
          totalAmount: '0',
        })
        .returning();

      const claimed = await tx
        .update(usageEvents)
        .set({ invoiceId: invoice.id } as any)
        .where(
          and(
            eq(usageEvents.customerId, customerId),
            isNull(usageEvents.invoiceId),
          ),
        )
        .returning({
          eventType: usageEvents.eventType,
          units: usageEvents.units,
        });
      const usage = totalsOf(claimed);

      const [closed] = await tx
        .update(invoices)
        .set({
          totalUnits: usage.units,
          totalTokens: usage.tokens,
          totalAmount: price(plan, usage).totalAmount.toFixed(2),
        })
        .where(eq(invoices.id, invoice.id))
        .returning();

      await tx
        .update(customerUsageSummaries)
        .set({ currentPeriodStart: next.start, currentPeriodEnd: next.end })
        .where(eq(customerUsageSummaries.customerId, customerId));

      // a plan change waiting for this moment starts with the new period
      await tx
        .update(customers)
        .set({
          planId: sql`coalesce(${customers.nextPlanId}, ${customers.planId})`,
          nextPlanId: null,
        } as any)
        .where(eq(customers.id, customerId));

      return closed;
    });
  }

  async findById(id: string) {
    const invoice = await this.db.conn.query.invoices.findFirst({
      where: eq(invoices.id, id),
      with: { lines: { orderBy: [asc(invoiceLines.position)] } },
    });
    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }
    return invoice;
  }

  findByCustomer(customerId: string) {
    return this.db.conn
      .select()
      .from(invoices)
      .where(eq(invoices.customerId, customerId))
      .orderBy(desc(invoices.createdAt));
  }

  findUnissued() {
    return this.db.conn
      .select({ id: invoices.id })
      .from(invoices)
      .where(inArray(invoices.status, ['PENDING', 'FAILED']));
  }

  /** Safe to repeat: lines are replaced, never appended. */
  async markIssued(id: string, lines: InvoiceLine[], fileKey: string) {
    await this.db.conn.transaction(async (tx) => {
      await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, id));
      await tx.insert(invoiceLines).values(
        lines.map((line, position) => ({
          invoiceId: id,
          position,
          kind: line.kind,
          description: line.description,
          quantity: line.quantity?.toString(),
          amount: line.amount.toFixed(2),
        })) as any,
      );
      await tx
        .update(invoices)
        .set({
          status: 'ISSUED',
          fileKey,
          issuedAt: new Date(),
          error: null,
        } as any)
        .where(eq(invoices.id, id));
    });
  }

  async markFailed(id: string, error: string) {
    await this.db.conn
      .update(invoices)
      .set({ status: 'FAILED', error } as any)
      .where(eq(invoices.id, id));
  }
}
