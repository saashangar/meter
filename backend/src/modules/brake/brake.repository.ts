import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { type Cap, type Decision, monthOf, monthRange } from 'meter-core';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  capChanges,
  capSessions,
  costLines,
  customerCaps,
  customerDecisions,
  customers,
  usageEvents,
} from '../drizzle/schema';

export interface CapRow extends Cap {
  measure: 'money' | 'events';
  limit: string;
  goCheapAt: string;
  handOffAt: string;
  updatedAt: Date | null;
}

/** The connection, or the transaction a read must see the world from. */
type Reader = Pick<DrizzleService['conn'], 'select'>;

@Injectable()
export class BrakeRepository {
  constructor(private readonly db: DrizzleService) {}

  async customer(id: string) {
    const [row] = await this.db.conn
      .select({
        id: customers.id,
        name: customers.name,
        agentId: customers.agentId,
      })
      .from(customers)
      .where(eq(customers.id, id));
    return row;
  }

  async cap(
    customerId: string,
    db: Reader = this.db.conn,
  ): Promise<CapRow | null> {
    const [row] = await db
      .select()
      .from(customerCaps)
      .where(eq(customerCaps.customerId, customerId));
    return row
      ? {
          measure: row.measure,
          limit: row.limit,
          goCheapAt: row.goCheapAt,
          handOffAt: row.handOffAt,
          updatedAt: row.updatedAt,
        }
      : null;
  }

  async caps() {
    return this.db.conn
      .select({
        customerId: customerCaps.customerId,
        customerName: customers.name,
      })
      .from(customerCaps)
      .innerJoin(customers, eq(customers.id, customerCaps.customerId))
      .orderBy(asc(customers.name));
  }

  async setCap(customerId: string, cap: Omit<CapRow, 'updatedAt'>) {
    const values = {
      customerId,
      measure: cap.measure,
      limit: cap.limit,
      goCheapAt: cap.goCheapAt,
      handOffAt: cap.handOffAt,
      updatedAt: new Date(),
    } as any;
    await this.db.conn
      .insert(customerCaps)
      .values(values)
      .onConflictDoUpdate({ target: customerCaps.customerId, set: values });
  }

  async removeCap(customerId: string) {
    await this.db.conn
      .delete(customerCaps)
      .where(eq(customerCaps.customerId, customerId));
  }

  /** This month's spend, as the cap measures it: dollars of cost, or events. */
  async spent(
    customerId: string,
    measure: Cap['measure'],
    at = new Date(),
    db: Reader = this.db.conn,
  ) {
    const { start, end } = monthRange(monthOf(at));
    const inMonth = and(
      eq(usageEvents.customerId, customerId),
      gte(usageEvents.timestamp, start),
      lt(usageEvents.timestamp, end),
    );
    if (measure === 'events') {
      const [row] = await db
        .select({ n: sql<string>`count(*)` })
        .from(usageEvents)
        .where(inMonth);
      return Number(row.n);
    }
    const [row] = await db
      .select({ amount: sql<string>`coalesce(sum(${costLines.amount}), 0)` })
      .from(costLines)
      .innerJoin(usageEvents, eq(usageEvents.id, costLines.usageEventId))
      .where(inMonth);
    return Number(row.amount);
  }

  /**
   * The answer a session got when it started. The first check for a session
   * records it; every later check, in parallel or not, reads the same row.
   */
  async admit(
    customerId: string,
    sessionId: string,
    decision: Decision,
    reason: string,
  ) {
    await this.db.conn
      .insert(capSessions)
      .values({ customerId, sessionId, decision, reason })
      .onConflictDoNothing({
        target: [capSessions.customerId, capSessions.sessionId],
      });
    const [row] = await this.db.conn
      .select()
      .from(capSessions)
      .where(
        and(
          eq(capSessions.customerId, customerId),
          eq(capSessions.sessionId, sessionId),
        ),
      );
    return row;
  }

  /**
   * Records a change of state, once. Takes the customer's row lock first,
   * then asks `decide` where they stand, reading inside the lock. Whoever
   * holds the lock sees every event committed before it, so the recorded
   * state only follows the month's real spend: a slower request can never
   * write back an answer computed from an older, smaller total.
   */
  async moveTo(
    customerId: string,
    decide: (db: Reader) => Promise<{ decision: Decision; spent: number }>,
  ) {
    return this.db.conn.transaction(async (tx) => {
      await tx
        .insert(customerDecisions)
        .values({ customerId, decision: 'ok' })
        .onConflictDoNothing();
      const [current] = await tx
        .select()
        .from(customerDecisions)
        .where(eq(customerDecisions.customerId, customerId))
        .for('update');
      const { decision, spent } = await decide(tx);
      if (current.decision === decision) return null;
      await tx
        .update(customerDecisions)
        .set({ decision, updatedAt: new Date() } as any)
        .where(eq(customerDecisions.customerId, customerId));
      const [change] = await tx
        .insert(capChanges)
        .values({
          customerId,
          from: current.decision,
          to: decision,
          spent: spent.toString(),
        })
        .returning();
      return change;
    });
  }

  async decisionOf(customerId: string): Promise<Decision> {
    const [row] = await this.db.conn
      .select({ decision: customerDecisions.decision })
      .from(customerDecisions)
      .where(eq(customerDecisions.customerId, customerId));
    return row?.decision ?? 'ok';
  }

  async changes(customerId: string, start: Date, end: Date) {
    return this.db.conn
      .select()
      .from(capChanges)
      .where(
        and(
          eq(capChanges.customerId, customerId),
          gte(capChanges.at, start),
          lt(capChanges.at, end),
        ),
      )
      .orderBy(desc(capChanges.at));
  }
}
