import { createHmac } from 'node:crypto';

/** The header every request from Meter carries. */
export const SIGNATURE_HEADER = 'x-meter-signature';

/**
 * Signs a body as `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`.
 * The receiver recomputes it with the shared secret and refuses a stale `t`:
 * see examples/verify-signature.mjs, which the README quotes.
 */
export function sign(body: string, secret: string, now = Date.now()) {
  const t = Math.floor(now / 1000);
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${v1}`;
}
