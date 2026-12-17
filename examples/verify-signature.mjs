// Verifies a request from Meter in your app. Plain Node, no dependencies.
//
//   import { verifyMeter } from './verify-signature.mjs';
//   const ok = verifyMeter(rawBody, req.headers['x-meter-signature'], process.env.METER_HOOK_SECRET);
//
// Pass the body exactly as it arrived (a string or Buffer), before any JSON
// parsing. Refuse the request when this returns false.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** How old a signature may be, in seconds. Older ones are replays. */
export const WINDOW_SECONDS = 300;

export function verifyMeter(rawBody, header, secret, now = Date.now()) {
  if (typeof header !== 'string' || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=', 2)));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(parts.v1 ?? '')) return false;
  if (Math.abs(now / 1000 - t) > WINDOW_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  return timingSafeEqual(expected, Buffer.from(parts.v1, 'hex'));
}
