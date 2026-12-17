import * as http from 'node:http';
import * as https from 'node:https';
import { requireEnv } from '../../env';
import { parseHookUrl, resolveSafe, UnsafeUrlError } from './safe-url';
import { SIGNATURE_HEADER, sign } from './signature';

/** Each try gives up after this long. */
export const TIMEOUT_MS = 3_000;
/** Waits between tries: three tries in all. */
export const BACKOFF_MS = [250, 1_000];

export interface Delivery {
  ok: boolean;
  status?: number;
  attempts: number;
  error?: string;
}

/** One signed POST to an address that was checked a moment ago. */
async function post(url: URL, body: string): Promise<number> {
  const target = await resolveSafe(url);
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'user-agent': 'meter-hooks',
          [SIGNATURE_HEADER]: sign(body, requireEnv('HOOK_SECRET')),
        },
        // connect to the address that passed the check, never a second lookup
        lookup: (_host, options, cb) => {
          if ((options as { all?: boolean }).all)
            cb(null, [target] as never, undefined as never);
          else cb(null, target.address, target.family);
        },
        timeout: TIMEOUT_MS,
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      },
    );
    req.on('timeout', () =>
      req.destroy(new Error(`no answer in ${TIMEOUT_MS} ms`)),
    );
    req.on('error', reject);
    req.end(body);
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Posts a JSON payload, signed, to a URL the founder declared. Retries a
 * network error, a timeout or a 5xx with backoff; a 4xx is an answer and is
 * not retried. A URL that resolves privately is refused before any request.
 */
export async function deliver(
  rawUrl: string,
  payload: unknown,
): Promise<Delivery> {
  const body = JSON.stringify(payload);
  let url: URL;
  try {
    url = parseHookUrl(rawUrl);
  } catch (e) {
    return { ok: false, attempts: 0, error: (e as Error).message };
  }
  let attempts = 0;
  let error = '';
  for (;;) {
    attempts++;
    try {
      const status = await post(url, body);
      if (status >= 200 && status < 300) return { ok: true, status, attempts };
      error = `answered ${status}`;
      if (status < 500) return { ok: false, status, attempts, error };
    } catch (e) {
      if (e instanceof UnsafeUrlError)
        return { ok: false, attempts, error: e.message };
      error = (e as Error).message;
    }
    const pause = BACKOFF_MS[attempts - 1];
    if (pause === undefined) return { ok: false, attempts, error };
    await wait(pause);
  }
}
