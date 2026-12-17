import { lineCost, priceAt } from './cost';
import { DEMO_AGENTS, DEMO_CUSTOMERS, demoEvents, demoPriceRows, monthStart, type DemoEvent } from './demo';
import { forecastWarning } from './forecast';
import { monthOf } from './period';

/**
 * The demo's "a forecast arrives": Rina's chats start climbing. Her extra
 * chats are placed on the whole days of this month so far, climbing a little
 * more each day, just steep enough that the shipped model warns about her
 * today. The climb is made up, like every demo number; the warning, the
 * projection and the score are the model's own.
 *
 * Null when no climb would do: too early in the month (the model needs a few
 * whole days) or too late (it learned to warn a week ahead, and a $99 month
 * has no week left to warn about).
 */
export const FORECAST_DEMO_CUSTOMER = 'rina';
const DAY = 86_400_000;
const CHAT = [
  { item: 'chat_model', units: 1 },
  { item: 'doc_search', units: 1 },
];

export function demoForecastEvents(now: Date): DemoEvent[] | null {
  const start = monthStart(now, 0);
  const n = Math.floor((now.getTime() - start.getTime()) / DAY);
  const days = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const who = DEMO_CUSTOMERS.find((c) => c.slug === FORECAST_DEMO_CUSTOMER)!;
  const agent = DEMO_AGENTS.find((a) => a.slug === who.agent)!;
  const price = Number(agent.plans.find((p) => p.tier === who.tier)!.baseFee);
  const prices = demoPriceRows(now);
  const costOf = (e: DemoEvent) => e.cost_lines.reduce((s, l) => s + Number(lineCost(l.units, priceAt(prices, l.item, e.timestamp)!.unitPrice)), 0);

  // what she already costs on each whole day
  const base = Array<number>(n).fill(0);
  for (const e of demoEvents(now)) {
    if (e.customer !== who.slug) continue;
    const d = Math.floor((new Date(e.timestamp).getTime() - start.getTime()) / DAY);
    if (d >= 0 && d < n) base[d] += costOf(e);
  }
  const perChat = CHAT.reduce((s, l) => s + Number(priceAt(prices, l.item, start)!.unitPrice) * l.units, 0);
  const chatsOn = (scale: number, d: number) => Math.round((scale * (price / days) * ((d + 1) / n) ** 2) / perChat);

  for (let scale = 0.4; scale < 12; scale *= 1.12) {
    const daily = base.map((b, d) => b + chatsOn(scale, d) * perChat);
    if (!forecastWarning({ daily, price, days, kind: agent.kind })) continue;
    const events: DemoEvent[] = [];
    const month = monthOf(start);
    for (let d = 0; d < n; d++) {
      const k = chatsOn(scale, d);
      for (let i = 0; i < k; i++) {
        events.push({
          customer: who.slug,
          event_id: `demo-forecast-${month}-${who.slug}-${d + 1}-${i + 1}`,
          eventType: 'API_CALL',
          units: 1,
          outcome: 'resolved',
          timestamp: new Date(start.getTime() + d * DAY + Math.floor(((i + 0.5) / k) * DAY)).toISOString(),
          duration_ms: 60_000 + ((i * 7919) % 180_000),
          cost_lines: CHAT,
        });
      }
    }
    return events;
  }
  return null;
}
