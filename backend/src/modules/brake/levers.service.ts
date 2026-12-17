import {
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { ASK_FIRST, LEVERS, type LeverKey } from 'meter-core';
import { DrizzleService } from '../drizzle/drizzle.service';
import { customers, leverPulls, levers } from '../drizzle/schema';
import { deliver } from '../hooks/deliver';
import { unsafeReason } from '../hooks/hooks.module';
import { DeclareLeversDto, LeverPullView, LeverView } from './brake.dto';

type PullRow = typeof leverPulls.$inferSelect;
const pullView = (p: PullRow): LeverPullView => ({
  id: p.id,
  customerId: p.customerId,
  lever: p.lever,
  from: p.from,
  to: p.to,
  status: p.status,
  createdAt: p.createdAt,
  ...(p.error ? { error: p.error } : {}),
});

/**
 * Levers are what the founder's app said Meter may change. Meter asks the
 * app at the declared URL, signed; the app does the change. Undo asks it to
 * put the value back.
 */
@Injectable()
export class LeversService {
  constructor(private readonly db: DrizzleService) {}

  async list(): Promise<{ levers: LeverView[] }> {
    const rows = await this.db.conn
      .select()
      .from(levers)
      .orderBy(asc(levers.key));
    return {
      levers: rows.map((r) => ({
        key: r.key,
        url: r.url,
        enabled: r.enabled,
        askFirst: ASK_FIRST[r.key],
        values: [...LEVERS[r.key]],
      })),
    };
  }

  async declare(dto: DeclareLeversDto) {
    const keys = dto.levers.map((l) => l.key);
    if (new Set(keys).size !== keys.length)
      throw new UnprocessableEntityException('Each lever once');
    for (const l of dto.levers) {
      const why = await unsafeReason(l.url);
      if (why)
        throw new UnprocessableEntityException(
          `The ${l.key} lever's URL is refused: ${why}`,
        );
    }
    await this.db.conn.transaction(async (tx) => {
      await tx.delete(levers);
      if (dto.levers.length)
        await tx
          .insert(levers)
          .values(dto.levers.map((l) => ({ key: l.key, url: l.url })));
    });
    return this.list();
  }

  async toggle(key: LeverKey, enabled: boolean) {
    const [row] = await this.db.conn
      .update(levers)
      .set({ enabled } as any)
      .where(eq(levers.key, key))
      .returning();
    if (!row) throw new NotFoundException('That lever was not declared');
    return this.list();
  }

  private async customer(id: string) {
    const [row] = await this.db.conn
      .select({ id: customers.id, name: customers.name })
      .from(customers)
      .where(eq(customers.id, id));
    if (!row) throw new NotFoundException('Customer not found');
    return row;
  }

  /** The pull that set a lever's current value for a customer, if any. */
  private async lastDone(customerId: string, lever: LeverKey) {
    const [row] = await this.db.conn
      .select()
      .from(leverPulls)
      .where(
        and(
          eq(leverPulls.customerId, customerId),
          eq(leverPulls.lever, lever),
          eq(leverPulls.status, 'done'),
        ),
      )
      .orderBy(desc(leverPulls.createdAt))
      .limit(1);
    return row;
  }

  async state(customerId: string) {
    await this.customer(customerId);
    const declared = await this.db.conn
      .select()
      .from(levers)
      .where(eq(levers.enabled, true))
      .orderBy(asc(levers.key));
    const out = [];
    for (const l of declared) {
      const last = await this.lastDone(customerId, l.key);
      out.push({
        key: l.key,
        value: last?.to ?? LEVERS[l.key][0],
        ...(last ? { pullId: last.id } : {}),
      });
    }
    return { customerId, levers: out };
  }

  private async ask(lever: typeof levers.$inferSelect, payload: object) {
    const result = await deliver(lever.url, payload);
    return result;
  }

  async pull(
    customerId: string,
    key: LeverKey,
    to: string,
  ): Promise<LeverPullView> {
    const customer = await this.customer(customerId);
    const [lever] = await this.db.conn
      .select()
      .from(levers)
      .where(eq(levers.key, key));
    if (!lever || !lever.enabled)
      throw new NotFoundException(
        'That lever is not declared, or is switched off',
      );
    if (!(LEVERS[key] as readonly string[]).includes(to))
      throw new UnprocessableEntityException(
        `${key} takes ${LEVERS[key].join(' or ')}`,
      );
    const from = (await this.lastDone(customerId, key))?.to ?? LEVERS[key][0];
    if (from === to)
      throw new ConflictException(`${customer.name} is already on ${to}`);
    const [pull] = await this.db.conn
      .insert(leverPulls)
      .values({ customerId, lever: key, from, to, status: 'failed' })
      .returning();
    const result = await this.ask(lever, {
      type: 'lever.pull',
      id: pull.id,
      lever: key,
      customer_id: customerId,
      customer_name: customer.name,
      from,
      to,
    });
    const [saved] = await this.db.conn
      .update(leverPulls)
      .set(
        (result.ok
          ? { status: 'done', error: null }
          : { error: result.error }) as any,
      )
      .where(eq(leverPulls.id, pull.id))
      .returning();
    if (!result.ok)
      throw new BadGatewayException(
        `Your app did not take it: ${result.error}`,
      );
    return pullView(saved);
  }

  /** Asks the app to put the value back. Only the latest pull of a lever can be undone. */
  async undo(pullId: string): Promise<LeverPullView> {
    const [pull] = await this.db.conn
      .select()
      .from(leverPulls)
      .where(eq(leverPulls.id, pullId));
    if (!pull) throw new NotFoundException('No such lever pull');
    if (pull.status !== 'done')
      throw new ConflictException(
        pull.status === 'undone'
          ? 'Already undone'
          : 'That pull did not go through',
      );
    const latest = await this.lastDone(pull.customerId, pull.lever);
    if (latest?.id !== pull.id)
      throw new ConflictException('A later change replaced it; undo that one');
    const [lever] = await this.db.conn
      .select()
      .from(levers)
      .where(eq(levers.key, pull.lever));
    if (!lever) throw new NotFoundException('That lever is no longer declared');
    const customer = await this.customer(pull.customerId);
    const result = await this.ask(lever, {
      type: 'lever.undo',
      id: pull.id,
      lever: pull.lever,
      customer_id: pull.customerId,
      customer_name: customer.name,
      from: pull.to,
      to: pull.from,
    });
    if (!result.ok)
      throw new BadGatewayException(
        `Your app did not take the undo: ${result.error}`,
      );
    const [saved] = await this.db.conn
      .update(leverPulls)
      .set({ status: 'undone', undoneAt: new Date() } as any)
      .where(eq(leverPulls.id, pull.id))
      .returning();
    return pullView(saved);
  }

  async pulls(customerId: string, since: Date) {
    const rows = await this.db.conn
      .select()
      .from(leverPulls)
      .where(eq(leverPulls.customerId, customerId))
      .orderBy(desc(leverPulls.createdAt));
    return rows.filter((r) => r.createdAt >= since);
  }
}
