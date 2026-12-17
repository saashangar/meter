import { BullModule, InjectQueue, Process, Processor } from '@nestjs/bull';
import { Injectable, Logger, Module } from '@nestjs/common';
import { Job, Queue } from 'bull';
import { eq, inArray } from 'drizzle-orm';
import { DrizzleService } from '../drizzle/drizzle.service';
import { capChanges, customers, settings } from '../drizzle/schema';
import { deliver } from './deliver';
import { parseHookUrl, resolveSafe, UnsafeUrlError } from './safe-url';

export type SettingKey = 'hook_url' | 'brand_name' | 'demo_fixture';

@Injectable()
export class SettingsRepository {
  constructor(private readonly db: DrizzleService) {}

  async get(key: SettingKey) {
    const [row] = await this.db.conn
      .select()
      .from(settings)
      .where(eq(settings.key, key));
    return row?.value;
  }

  async all() {
    const rows = await this.db.conn
      .select()
      .from(settings)
      .where(inArray(settings.key, ['hook_url', 'brand_name']));
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Partial<
      Record<SettingKey, string>
    >;
  }

  async set(key: SettingKey, value: string | null) {
    if (value === null) {
      await this.db.conn.delete(settings).where(eq(settings.key, key));
      return;
    }
    await this.db.conn
      .insert(settings)
      .values({ key, value, updatedAt: new Date() } as any)
      .onConflictDoUpdate({
        target: settings.key,
        set: { value, updatedAt: new Date() } as any,
      });
  }
}

/** Refuses a URL that is malformed or reaches a private address. Returns the reason, or null. */
export async function unsafeReason(raw: string): Promise<string | null> {
  try {
    await resolveSafe(parseHookUrl(raw));
    return null;
  } catch (e) {
    if (e instanceof UnsafeUrlError) return e.message;
    throw e;
  }
}

/** Sends each change of a customer's state to the founder's webhook, signed, retried by the queue. */
@Injectable()
export class HooksService {
  constructor(@InjectQueue('hooks') private readonly queue: Queue) {}

  async announce(changeId: string) {
    await this.queue.add(
      'state-changed',
      { changeId },
      {
        attempts: 5,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: true,
      },
    );
  }
}

@Processor('hooks')
export class HooksProcessor {
  private readonly logger = new Logger(HooksProcessor.name);

  constructor(
    private readonly db: DrizzleService,
    private readonly settingsRepo: SettingsRepository,
  ) {}

  @Process('state-changed')
  async stateChanged(job: Job<{ changeId: string }>) {
    const [row] = await this.db.conn
      .select({ change: capChanges, customerName: customers.name })
      .from(capChanges)
      .innerJoin(customers, eq(customers.id, capChanges.customerId))
      .where(eq(capChanges.id, job.data.changeId));
    if (!row) return;
    const url = await this.settingsRepo.get('hook_url');
    const mark = (delivered: boolean, error?: string) =>
      this.db.conn
        .update(capChanges)
        .set({
          attempts: row.change.attempts + 1,
          deliveredAt: delivered ? new Date() : null,
          lastError: error ?? null,
        } as any)
        .where(eq(capChanges.id, row.change.id));
    if (!url) {
      await mark(false, 'No webhook URL is set');
      return;
    }
    const result = await deliver(url, {
      type: 'customer.state_changed',
      id: row.change.id,
      customer_id: row.change.customerId,
      customer_name: row.customerName,
      from: row.change.from,
      to: row.change.to,
      spent: Number(row.change.spent),
      at: row.change.at.toISOString(),
    });
    await mark(result.ok, result.error);
    if (!result.ok) {
      this.logger.warn(
        `Webhook for change ${row.change.id} failed: ${result.error}`,
      );
      throw new Error(result.error);
    }
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: 'hooks' })],
  providers: [SettingsRepository, HooksService, HooksProcessor],
  exports: [SettingsRepository, HooksService],
})
export class HooksModule {}
