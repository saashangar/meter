import { rollup } from 'meter-core';
import { costLines, usageEvents } from '../drizzle/schema';

type EventRow = typeof usageEvents.$inferSelect;
type LineRow = typeof costLines.$inferSelect;

const num = (value: string | null) => (value === null ? null : Number(value));

/** Numeric columns leave the API as numbers, whatever the driver returns. */
export function eventRowView(event: EventRow) {
  return {
    id: event.id,
    eventId: event.eventId,
    eventType: event.eventType,
    units: Number(event.units),
    outcome: event.outcome,
    timestamp: event.timestamp,
    invoiceId: event.invoiceId,
    durationMs: event.durationMs,
    traceId: event.traceId,
  };
}

export function costLineView(line: LineRow) {
  return {
    item: line.item,
    kind: line.kind,
    units: num(line.units),
    amount: Number(line.amount),
    unitPrice: num(line.unitPrice),
    priceId: line.priceId,
    priceEffectiveFrom: line.priceEffectiveFrom,
  };
}

/** The event, its one cost total, and the lines that total opens into. */
export function costedEventView(event: EventRow, lines: LineRow[]) {
  const sorted = [...lines].sort((a, b) => a.position - b.position);
  return {
    ...eventRowView(event),
    cost: rollup(sorted.map((l) => ({ kind: l.kind, amount: l.amount }))),
    costLines: sorted.map(costLineView),
  };
}
