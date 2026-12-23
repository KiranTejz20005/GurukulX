import { lookup as dnsLookup } from 'dns';
import * as http from 'http';
import * as https from 'https';
import { BlockList, isIP, LookupFunction } from 'net';

const blockedV4 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blockedV4.addSubnet(net, bits, 'ipv4');

// Only global unicast IPv6 is reachable, minus ranges that embed or tunnel other addresses.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList();
for (const [net, bits] of [
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const)
  blockedV6.addSubnet(net, bits, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blockedV4.check(ip, 'ipv4');
  if (family === 6)
    return globalV6.check(ip, 'ipv6') && !blockedV6.check(ip, 'ipv6');
  return false;
}

/** Why this URL cannot be a webhook target, or null when it is acceptable. */
export function webhookUrlProblem(
  raw: string,
  allowPrivate: boolean,
): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'Enter a complete URL, for example https://example.com/hooks';
  }
  if (url.username || url.password)
    return 'The URL must not contain a user name or password';
  if (allowPrivate && /^https?:$/.test(url.protocol)) return null;
  if (url.protocol !== 'https:') return 'The URL must start with https://';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) ? !isPublicAddress(host) : isLocalName(host))
    return 'The URL must point to a public internet address';
  return null;
}

const isLocalName = (h: string) =>
  !h.includes('.') ||
  /(^|\.)(localhost|local|internal|lan|home\.arpa)\.?$/i.test(h);

/**
 * Resolves the name once and connects to exactly the address that was checked, so a DNS answer that changes
 * between check and use cannot redirect the request into the private network.
 */
const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, found) => {
    const addresses = found;
    if (err) return callback(err, '', 0);
    const bad = addresses.find((a) => !isPublicAddress(a.address));
    if (bad || !addresses.length)
      return callback(
        new Error('Host does not resolve to a public address'),
        '',
        0,
      );
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** POSTs JSON without following redirects; resolves with the status code and ignores the response body. */
export function postJson(
  target: string,
  body: string,
  headers: Record<string, string>,
  opts: { allowPrivate: boolean; timeoutMs?: number },
): Promise<number> {
  const problem = webhookUrlProblem(target, opts.allowPrivate);
  if (problem) return Promise.reject(new Error(problem));
  const url = new URL(target);
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const send = url.protocol === 'https:' ? https.request : http.request;
  return new Promise((resolve, reject) => {
    const req = send(
      url,
      {
        method: 'POST',
        agent: false,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'GurukulX-Webhooks/1',
          ...headers,
        },
        ...(opts.allowPrivate ? {} : { lookup: publicOnlyLookup }),
      },
      (res) => {
        clearTimeout(deadline);
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    // A total deadline: socket timeouts alone never fire for a server that trickles bytes.
    const deadline = setTimeout(
      () => req.destroy(new Error(`No response within ${timeoutMs / 1000}s`)),
      timeoutMs,
    );
    req.on('error', (e) => {
      clearTimeout(deadline);
      reject(e);
    });
    req.end(body);
  });
}
