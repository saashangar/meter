import { toMicros } from './money';

/** What the founder's app should do with the next piece of new work. */
export type Decision = 'ok' | 'go_cheap' | 'hand_off';

/** money: dollars of cost this month. events: calls, chats or runs this month. */
export type CapMeasure = 'money' | 'events';

export interface Cap {
  measure: CapMeasure;
  /** The cap itself, in dollars or events */
  limit: string | number;
  /** Shares of the limit, e.g. 0.8 and 1 */
  goCheapAt: string | number;
  handOffAt: string | number;
}

const share = (s: string | number) => BigInt(Math.round(Number(s) * 10_000));

/**
 * Where a customer stands against their cap, for work that has not started.
 * Exact: spend and limit compare in micros, shares to four decimals, and a
 * threshold counts as reached when spend equals it. No cap means ok.
 */
export function capDecision(spent: string | number, cap: Cap | null | undefined): Decision {
  if (!cap) return 'ok';
  const used = toMicros(spent) * 10_000n;
  const limit = toMicros(cap.limit);
  if (used >= limit * share(cap.handOffAt)) return 'hand_off';
  if (used >= limit * share(cap.goCheapAt)) return 'go_cheap';
  return 'ok';
}

/** The spend at which each threshold is reached: to the cent for money, a whole event for events. */
export function capThresholds(cap: Cap) {
  const at = (s: string | number) => {
    const exact = Number(cap.limit) * Number(s);
    return cap.measure === 'events' ? Math.ceil(exact - 1e-9) : Math.round(exact * 100) / 100;
  };
  return { goCheap: at(cap.goCheapAt), handOff: at(cap.handOffAt) };
}

/** Plain words for a decision, the same in the API's reason and the dashboard. */
export function decisionReason(decision: Decision, spent: number, cap: Cap | null | undefined): string {
  if (!cap) return 'No cap is set for this customer.';
  const what = (n: number) => (cap.measure === 'money' ? `$${n.toFixed(2)}` : `${n} ${n === 1 ? 'event' : 'events'}`);
  const t = capThresholds(cap);
  if (decision === 'hand_off') return `This month has reached ${what(spent)}, past the hand-off point of ${what(t.handOff)}.`;
  if (decision === 'go_cheap') return `This month has reached ${what(spent)}, past the cheaper-model point of ${what(t.goCheap)}.`;
  return `This month is at ${what(spent)}, under the cheaper-model point of ${what(t.goCheap)}.`;
}

/** Levers the founder's app can declare, and the values each one takes. The first value is where it starts. */
export const LEVERS = {
  model: ['standard', 'cheap'],
  reread: ['nightly', 'weekly'],
  pause: ['on', 'paused'],
} as const;
export type LeverKey = keyof typeof LEVERS;
export type LeverValue<K extends LeverKey = LeverKey> = (typeof LEVERS)[K][number];
export const LEVER_KEYS = Object.keys(LEVERS) as LeverKey[];
/** Levers the buyer would feel ask first; the rest are one click with Undo. */
export const ASK_FIRST: Record<LeverKey, boolean> = { model: true, reread: false, pause: true };
