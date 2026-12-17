import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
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
import { InvoiceLine, Plan, price } from './pricing';

@Injectable()
export class InvoiceRepository {
  constructor(private readonly db: DrizzleService) {}

  /**
   * Closes the open period in one transaction: snapshot the totals into a
   * PENDING invoice, claim its events and start a new period. The summary row
   * lock makes concurrent ingest wait, so no event falls between periods.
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
        .innerJoin(billingPlans, eq(billingPlans.tier, customers.plan))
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
          totalUnits: summary.totalUnits,
          totalTokens: summary.totalTokens,
          plan,
          totalAmount: price(plan, {
            units: summary.totalUnits,
            tokens: summary.totalTokens,
          }).totalAmount.toFixed(2),
        } as any)
        .returning();

      await tx
        .update(usageEvents)
        .set({ invoiceId: invoice.id } as any)
        .where(
          and(
            eq(usageEvents.customerId, customerId),
            isNull(usageEvents.invoiceId),
          ),
        );

      await tx
        .update(customerUsageSummaries)
        .set({
          currentPeriodStart: next.start,
          currentPeriodEnd: next.end,
          totalUnits: '0',
          totalTokens: '0',
        } as any)
        .where(eq(customerUsageSummaries.customerId, customerId));

      return invoice;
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
