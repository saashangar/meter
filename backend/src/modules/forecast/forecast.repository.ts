import { Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { FORECAST, capThresholds, forecastWarning, monthOf } from 'meter-core';
import { BrakeRepository } from '../brake/brake.repository';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  agents,
  billingPlans,
  costLines,
  costWatches,
  customers,
  usageEvents,
} from '../drizzle/schema';
import { ForecastsView, ForecastView } from './forecast.dto';

const DAY_MS = 86_400_000;

/** The start of a day, UTC: the given YYYY-MM-DD, or today. */
export function dayStart(asOf?: string) {
  if (asOf) {
    const d = new Date(`${asOf}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== asOf)
      return null;
    return d;
  }
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/**
 * The forecast for every customer on a flat plan, from the whole days of the
 * month before `cutoff`. A prediction: nothing here is written to the books.
 */
@Injectable()
export class ForecastRepository {
  constructor(
    private readonly db: DrizzleService,
    private readonly brake: BrakeRepository,
  ) {}

  async forecasts(cutoff: Date): Promise<ForecastsView> {
    const month = monthOf(cutoff);
    const start = new Date(
      Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth(), 1),
    );
    const days = new Date(
      Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const n = Math.round((cutoff.getTime() - start.getTime()) / DAY_MS);
    const base = {
      asOf: cutoff.toISOString().slice(0, 10),
      month,
      model: {
        synthetic: true,
        ships: FORECAST.evaluation.ships,
        why: FORECAST.evaluation.why,
        lossFactor: FORECAST.settings.loss_factor,
      },
    };
    if (n < FORECAST.settings.min_day) return { ...base, forecasts: [] };

    const rows = await this.db.conn
      .select({
        customerId: usageEvents.customerId,
        day: sql<number>`extract(day from ${usageEvents.timestamp})::int`,
        cost: sql<string>`sum(${costLines.amount})`,
      })
      .from(costLines)
      .innerJoin(usageEvents, eq(usageEvents.id, costLines.usageEventId))
      .where(
        and(
          gte(usageEvents.timestamp, start),
          lt(usageEvents.timestamp, cutoff),
        ),
      )
      .groupBy(usageEvents.customerId, sql`2`);
    const daily = new Map<string, number[]>();
    for (const r of rows) {
      const series = daily.get(r.customerId) ?? Array<number>(n).fill(0);
      series[Number(r.day) - 1] = Number(r.cost);
      daily.set(r.customerId, series);
    }
    if (!daily.size) return { ...base, forecasts: [] };

    const people = await this.db.conn
      .select({
        customerId: customers.id,
        customerName: customers.name,
        agentName: agents.name,
        agentKind: agents.kind,
        plan: billingPlans,
      })
      .from(customers)
      .innerJoin(agents, eq(agents.id, customers.agentId))
      .innerJoin(billingPlans, eq(billingPlans.id, customers.planId))
      .where(inArray(customers.id, [...daily.keys()]));
    const watches = await this.db.conn
      .select()
      .from(costWatches)
      .where(inArray(costWatches.customerId, [...daily.keys()]));

    const out: ForecastView[] = [];
    for (const p of people) {
      // the model learned flat plans: a price that grows with use is not a loss it can see coming
      const flat =
        Number(p.plan.overageRate ?? 0) === 0 &&
        Number(p.plan.tokenOveragePerMillion ?? 0) === 0;
      const price = Number(p.plan.baseFee ?? 0);
      if (!flat || !(price > 0)) continue;
      const series = daily.get(p.customerId)!;
      const f = forecastWarning({
        daily: series,
        price,
        days,
        kind: p.agentKind,
      });
      if (!f) continue;
      const cap = await this.brake.cap(p.customerId);
      const decision = await this.brake.decisionOf(p.customerId);
      const watch = watches.find((w) => w.customerId === p.customerId);
      out.push({
        customerId: p.customerId,
        customerName: p.customerName,
        agentName: p.agentName,
        agentKind: p.agentKind,
        plan: p.plan.tier,
        price,
        spent: Math.round(f.spent * 100) / 100,
        projected: f.projected,
        loss: f.loss,
        trend: Math.round(f.trend * 100) / 100,
        score: f.score,
        threshold: f.threshold,
        since: f.since,
        day: n,
        days,
        daily: series.map((v) => Math.round(v * 1e6) / 1e6),
        decision,
        watch: watch ? Number(watch.amount) : null,
        ...(cap
          ? {
              cap: {
                measure: cap.measure,
                limit: Number(cap.limit),
                goCheapAt: Number(cap.goCheapAt),
                handOffAt: Number(cap.handOffAt),
                goCheapFrom: capThresholds(cap).goCheap,
                handOffFrom: capThresholds(cap).handOff,
              },
            }
          : {}),
      });
    }
    out.sort((a, b) => b.loss - a.loss);
    return { ...base, forecasts: out };
  }
}
