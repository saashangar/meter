import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { capDecision, capThresholds, decisionReason } from 'meter-core';
import { HooksService } from '../hooks/hooks.module';
import { BrakeRepository, CapRow } from './brake.repository';
import { CapStatusView, CapView, CheckView, SetCapDto } from './brake.dto';

const capView = (cap: CapRow): CapView => {
  const t = capThresholds(cap);
  return {
    measure: cap.measure,
    limit: Number(cap.limit),
    goCheapAt: Number(cap.goCheapAt),
    handOffAt: Number(cap.handOffAt),
    goCheapFrom: t.goCheap,
    handOffFrom: t.handOff,
  };
};

/**
 * The brake. Meter never switches models or stops work itself: it answers
 * the founder's app, which does. Answers come from the usage Meter has
 * counted for this month, so checks reserve nothing and checks made at the
 * same moment get the same answer.
 */
@Injectable()
export class BrakeService {
  private readonly logger = new Logger(BrakeService.name);

  constructor(
    private readonly repo: BrakeRepository,
    private readonly hooks: HooksService,
  ) {}

  private async now(customerId: string) {
    const cap = await this.repo.cap(customerId);
    const spent = cap ? await this.repo.spent(customerId, cap.measure) : 0;
    const decision = capDecision(spent, cap);
    return {
      cap,
      spent,
      decision,
      reason: decisionReason(decision, spent, cap),
    };
  }

  async check(customerId: string, sessionId?: string): Promise<CheckView> {
    const { cap, spent, decision, reason } = await this.now(customerId);
    const base = { spent, ...(cap ? { cap: capView(cap) } : {}) };
    if (!sessionId) return { ...base, decision, reason };
    const session = await this.repo.admit(
      customerId,
      sessionId,
      decision,
      reason,
    );
    return {
      ...base,
      decision: session.decision,
      reason: session.reason,
      sessionId: session.sessionId,
      sessionStartedAt: session.createdAt,
    };
  }

  async status(customerId: string): Promise<CapStatusView> {
    const customer = await this.repo.customer(customerId);
    if (!customer) throw new NotFoundException('Customer not found');
    const { cap, spent, decision, reason } = await this.now(customerId);
    return {
      customerId,
      customerName: customer.name,
      spent,
      decision,
      reason,
      ...(cap ? { cap: capView(cap) } : {}),
    };
  }

  async list() {
    return {
      caps: await Promise.all(
        (await this.repo.caps()).map((c) => this.status(c.customerId)),
      ),
    };
  }

  async setCap(customerId: string, dto: SetCapDto) {
    if (!(await this.repo.customer(customerId)))
      throw new NotFoundException('Customer not found');
    if (dto.hand_off_at < dto.go_cheap_at)
      throw new UnprocessableEntityException(
        'hand_off_at must be at least go_cheap_at',
      );
    if (dto.measure === 'events' && !Number.isInteger(dto.limit))
      throw new UnprocessableEntityException('An events cap is a whole number');
    await this.repo.setCap(customerId, {
      measure: dto.measure,
      limit: dto.limit.toString(),
      goCheapAt: dto.go_cheap_at.toString(),
      handOffAt: dto.hand_off_at.toString(),
    });
    await this.evaluate(customerId);
    return this.status(customerId);
  }

  async removeCap(customerId: string) {
    if (!(await this.repo.customer(customerId)))
      throw new NotFoundException('Customer not found');
    await this.repo.removeCap(customerId);
    await this.evaluate(customerId);
    return this.status(customerId);
  }

  /** Notices a change of state once, records it for the timeline and sends the webhook. */
  async evaluate(customerId: string) {
    // most customers have no cap and were never anything but ok: nothing to record
    if (
      !(await this.repo.cap(customerId)) &&
      (await this.repo.decisionOf(customerId)) === 'ok'
    )
      return null;
    // where the customer stands is read under the lock, never before it
    const change = await this.repo.moveTo(customerId, async (db) => {
      const cap = await this.repo.cap(customerId, db);
      const spent = cap
        ? await this.repo.spent(customerId, cap.measure, new Date(), db)
        : 0;
      return { decision: capDecision(spent, cap), spent };
    });
    if (change) {
      this.logger.log(
        `Customer ${customerId} moved ${change.from} → ${change.to}`,
      );
      await this.hooks.announce(change.id);
    }
    return change;
  }

  /** After ingest: never lets a brake problem fail the event that was already recorded. */
  async evaluateQuietly(customerId: string) {
    try {
      await this.evaluate(customerId);
    } catch (e) {
      this.logger.error(
        `Could not evaluate the cap for ${customerId}: ${(e as Error).message}`,
      );
    }
  }
}
