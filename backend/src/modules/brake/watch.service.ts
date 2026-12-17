import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { monthOf } from 'meter-core';
import { DrizzleService } from '../drizzle/drizzle.service';
import { costWatches, watchAlerts } from '../drizzle/schema';
import { HooksService } from '../hooks/hooks.module';
import { BrakeRepository } from './brake.repository';

/**
 * "Tell me if they pass $99." A watch changes nothing for the customer: when
 * their cost this month passes the amount, Meter sends the founder's webhook,
 * once a month.
 */
@Injectable()
export class WatchService {
  private readonly logger = new Logger(WatchService.name);

  constructor(
    private readonly db: DrizzleService,
    private readonly repo: BrakeRepository,
    private readonly hooks: HooksService,
  ) {}

  async get(customerId: string) {
    if (!(await this.repo.customer(customerId)))
      throw new NotFoundException('Customer not found');
    const [watch] = await this.db.conn
      .select()
      .from(costWatches)
      .where(eq(costWatches.customerId, customerId));
    const [passed] = await this.db.conn
      .select()
      .from(watchAlerts)
      .where(
        and(
          eq(watchAlerts.customerId, customerId),
          eq(watchAlerts.month, monthOf(new Date())),
        ),
      );
    return {
      customerId,
      amount: watch ? Number(watch.amount) : null,
      passedAt: passed ? passed.at.toISOString() : null,
    };
  }

  async set(customerId: string, amount: number) {
    if (!(await this.repo.customer(customerId)))
      throw new NotFoundException('Customer not found');
    await this.db.conn
      .insert(costWatches)
      .values({ customerId, amount: amount.toFixed(2) })
      .onConflictDoUpdate({
        target: costWatches.customerId,
        set: { amount: amount.toFixed(2), updatedAt: new Date() } as any,
      });
    await this.check(customerId);
    return this.get(customerId);
  }

  async remove(customerId: string) {
    if (!(await this.repo.customer(customerId)))
      throw new NotFoundException('Customer not found');
    await this.db.conn
      .delete(costWatches)
      .where(eq(costWatches.customerId, customerId));
    return this.get(customerId);
  }

  /** Sends the webhook the first time this month's cost passes the watch. */
  async check(customerId: string) {
    const [watch] = await this.db.conn
      .select()
      .from(costWatches)
      .where(eq(costWatches.customerId, customerId));
    if (!watch) return null;
    const spent = await this.repo.spent(customerId, 'money');
    if (spent < Number(watch.amount)) return null;
    const [alert] = await this.db.conn
      .insert(watchAlerts)
      .values({
        customerId,
        month: monthOf(new Date()),
        amount: watch.amount,
        spent: spent.toFixed(6),
      })
      .onConflictDoNothing()
      .returning();
    if (!alert) return null;
    this.logger.log(`Customer ${customerId} passed $${watch.amount}`);
    await this.hooks.announceWatch(alert.id);
    return alert;
  }

  /** After ingest: a watch problem never fails the event that was already recorded. */
  async checkQuietly(customerId: string) {
    try {
      await this.check(customerId);
    } catch (e) {
      this.logger.error(
        `Could not check the watch for ${customerId}: ${(e as Error).message}`,
      );
    }
  }
}
