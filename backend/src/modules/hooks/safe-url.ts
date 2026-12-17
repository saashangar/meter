import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { requireEnv } from '../../env';

// Meter calls URLs the founder gives it. A URL that reaches inside the
// server's own network (the database, a cloud metadata endpoint, localhost)
// is refused, and the check runs on the addresses the name resolves to, at
// the moment of each call. The request then connects to the address that
// was checked, so a name that changes its answer in between gets nowhere.

// Two lists: a BlockList matches an IPv4 address against IPv4-mapped IPv6
// rules too, so one list with ::ffff:0:0/96 would refuse every IPv4 address.
const blocked4 = new BlockList();
const blocked6 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], // this network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
] as const)
  blocked4.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
  ['::ffff:0:0', 96], // IPv4-mapped, whatever it maps
  ['64:ff9b::', 96], // NAT64
  ['2002::', 16], // 6to4, which carries an IPv4 address inside
  ['2001::', 32], // Teredo, likewise
] as const)
  blocked6.addSubnet(net, bits, 'ipv6');

export class UnsafeUrlError extends Error {}

/** Whether an address is private, loopback, link-local or otherwise not on the public internet. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blocked4.check(address, 'ipv4');
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return blocked4.check(mapped[1], 'ipv4');
    return blocked6.check(address, 'ipv6');
  }
  return true;
}

/**
 * Hosts the operator lets through although they resolve privately, from
 * HOOK_PRIVATE_HOSTS: a comma-separated list of exact host names, or `none`.
 * For a founder's app on the same machine or network as Meter.
 */
function trustedHosts(): Set<string> {
  const raw = requireEnv('HOOK_PRIVATE_HOSTS').trim();
  if (raw === 'none') return new Set();
  return new Set(
    raw
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Parses and shape-checks a URL the founder gave. Throws UnsafeUrlError with the reason. */
export function parseHookUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('That is not a URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new UnsafeUrlError('Only http and https URLs');
  if (url.username || url.password)
    throw new UnsafeUrlError(
      'No credentials in the URL; Meter signs its requests',
    );
  return url;
}

/**
 * Resolves the URL's host and returns the address to connect to. Throws
 * UnsafeUrlError when any address the name resolves to is private, unless
 * the host is one the operator trusts.
 */
export async function resolveSafe(
  url: URL,
): Promise<{ address: string; family: 4 | 6 }> {
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const literal = isIP(host);
  const answers = literal
    ? [{ address: host, family: literal as 4 | 6 }]
    : ((await lookup(host, { all: true, verbatim: true }).catch(() => {
        throw new UnsafeUrlError(`${host} does not resolve`);
      })) as { address: string; family: 4 | 6 }[]);
  if (!answers.length) throw new UnsafeUrlError(`${host} does not resolve`);
  if (!trustedHosts().has(host)) {
    const inside = answers.find((a) => isPrivateAddress(a.address));
    if (inside)
      throw new UnsafeUrlError(
        `${host} resolves to ${inside.address}, a private address`,
      );
  }
  return answers[0];
}
