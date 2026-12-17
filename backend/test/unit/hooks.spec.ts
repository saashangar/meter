import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The resolver is swapped so a name can change its answer between two
// lookups, the way a rebinding attack does.
const answers = new Map<string, { address: string; family: 4 | 6 }[]>();
jest.mock('node:dns/promises', () => ({
  lookup: async (host: string) => {
    const a = answers.get(host);
    if (!a) throw new Error('ENOTFOUND');
    return a;
  },
}));

import { deliver } from '../../src/modules/hooks/deliver';
import {
  isPrivateAddress,
  parseHookUrl,
  resolveSafe,
  UnsafeUrlError,
} from '../../src/modules/hooks/safe-url';
import { SIGNATURE_HEADER } from '../../src/modules/hooks/signature';
// The published verify snippet, replays and tampering are tested end to end
// in vitest/api/hooks.test.ts, against a real API.

const SECRET = 'unit-test-secret-of-some-length';

beforeAll(() => {
  process.env.HOOK_SECRET = SECRET;
  process.env.HOOK_PRIVATE_HOSTS = 'pinned.test';
});

describe('private addresses', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a00:1',
    '2002:7f00:1::1',
    '2002:a00:1::',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
  ])('%s is private', (a) => expect(isPrivateAddress(a)).toBe(true));

  it.each([
    '93.184.216.34',
    '1.1.1.1',
    '2606:4700:4700::1111',
    '172.32.0.1',
    // next to Teredo, but not in it
    '2001:4860:4860::8888',
  ])('%s is public', (a) => expect(isPrivateAddress(a)).toBe(false));
});

describe('lever and webhook URLs', () => {
  it('takes only http and https, with no credentials', () => {
    expect(() => parseHookUrl('ftp://example.com/x')).toThrow(UnsafeUrlError);
    expect(() => parseHookUrl('https://a:b@example.com/x')).toThrow(
      UnsafeUrlError,
    );
    expect(() => parseHookUrl('not a url')).toThrow(UnsafeUrlError);
  });

  it.each([
    'http://127.0.0.1/levers',
    'http://10.0.0.5/levers',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/levers',
  ])('refuses %s', async (raw) => {
    await expect(resolveSafe(parseHookUrl(raw))).rejects.toThrow(
      /private address/,
    );
  });

  it('refuses a public-looking name that resolves private', async () => {
    answers.set('inside.example.com', [{ address: '10.9.8.7', family: 4 }]);
    await expect(
      resolveSafe(new URL('https://inside.example.com/levers')),
    ).rejects.toThrow('inside.example.com resolves to 10.9.8.7');
  });

  it('refuses when any one of the answers is private', async () => {
    answers.set('mixed.example.com', [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]);
    await expect(
      resolveSafe(new URL('https://mixed.example.com/')),
    ).rejects.toThrow(/private address/);
  });
});

describe('delivery', () => {
  let server: Server;
  let port: number;
  const got: { headers: IncomingMessage['headers']; body: string }[] = [];
  let status = 200;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        got.push({ headers: req.headers, body });
        res.statusCode = status;
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise((r) => server.close(r)));
  beforeEach(() => {
    got.length = 0;
    status = 200;
  });

  it('re-checks the name when it sends, so a name that turned private is refused', async () => {
    // public when it was declared...
    answers.set('rebind.example.com', [
      { address: '93.184.216.34', family: 4 },
    ]);
    await expect(
      resolveSafe(new URL('http://rebind.example.com/')),
    ).resolves.toMatchObject({ address: '93.184.216.34' });
    // ...private by the time Meter calls it
    answers.set('rebind.example.com', [{ address: '127.0.0.1', family: 4 }]);
    const d = await deliver(`http://rebind.example.com:${port}/`, { a: 1 });
    expect(d).toMatchObject({ ok: false, attempts: 1 });
    expect(d.error).toMatch(/private address/);
    expect(got).toHaveLength(0);
  });

  it('connects to the address it checked, not to a second lookup', async () => {
    // pinned.test is trusted here and resolves only through the checked answer;
    // the system resolver has never heard of it
    answers.set('pinned.test', [{ address: '127.0.0.1', family: 4 }]);
    const d = await deliver(`http://pinned.test:${port}/levers`, { a: 1 });
    expect(d).toMatchObject({ ok: true, status: 200, attempts: 1 });
    expect(got).toHaveLength(1);
  });

  it('signs the timestamp and the exact body', async () => {
    answers.set('pinned.test', [{ address: '127.0.0.1', family: 4 }]);
    await deliver(`http://pinned.test:${port}/`, { type: 'x', n: 1 });
    const { headers, body } = got[0];
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(
      String(headers[SIGNATURE_HEADER]),
    )!;
    expect(Math.abs(Date.now() / 1000 - Number(t))).toBeLessThan(5);
    expect(v1).toBe(
      createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex'),
    );
  });

  it('retries a 5xx with backoff, and takes a 4xx as an answer', async () => {
    answers.set('pinned.test', [{ address: '127.0.0.1', family: 4 }]);
    status = 503;
    const down = await deliver(`http://pinned.test:${port}/`, {});
    expect(down).toMatchObject({
      ok: false,
      attempts: 3,
      error: 'answered 503',
    });
    status = 404;
    const gone = await deliver(`http://pinned.test:${port}/`, {});
    expect(gone).toMatchObject({ ok: false, attempts: 1, status: 404 });
  });
});
