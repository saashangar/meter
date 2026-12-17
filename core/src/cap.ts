import { toMicros } from './money';

/** ok: room left. near: at or past the warning share. over: the cap is spent. */
export type CapState = 'ok' | 'near' | 'over';

/**
 * Where spending stands against a cap. No cap means ok. `nearShare` is the
 * share of the cap at which the state turns near (0.8 = 80 %).
 */
export function capState(
  spent: string | number,
  cap: string | number | null | undefined,
  nearShare = 0.8,
): CapState {
  if (cap === null || cap === undefined) return 'ok';
  const limit = toMicros(cap);
  const used = toMicros(spent);
  if (used >= limit) return 'over';
  // compare in micros: used >= limit × share, share kept to 4 decimals
  const share = BigInt(Math.round(nearShare * 10_000));
  return used * 10_000n >= limit * share ? 'near' : 'ok';
}
