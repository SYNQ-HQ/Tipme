import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http';
import { isIP, type LookupFunction } from 'node:net';
import {
  isPublicAddress,
  type ResolvedAddress,
  type WebhookLookup,
} from '@tipme/database';

/*
 * Ops' reachability check of an app's website and privacy page (public API step 8, fix round 1; plan
 * Task 10). The webhook safety rules (webhook-address.ts, the worker's transport): `https` on port 443
 * only, the name resolved once and every address public, the connection made to the checked address,
 * no redirect followed, one time limit for the whole try, and only the status read (the body is never
 * downloaded). A checklist item for staff, never a block.
 */

export interface ReachableResult {
  reachable: boolean;
  /** The page's HTTP status, when it answered. */
  status: number | null;
  problem:
    | 'refused_address'
    | 'dns_failed'
    | 'timeout'
    | 'connection_failed'
    | 'redirect'
    | 'http_status'
    | null;
}

export interface ReachableOptions {
  lookup?: WebhookLookup;
  /** Tests only widen it. */
  isAllowed?: (address: string) => boolean;
  /** Tests pass `http.request` to reach a local receiver. */
  request?: (
    options: RequestOptions,
    callback: (response: IncomingMessage) => void,
  ) => ClientRequest;
  timeoutMs?: number;
  /** Tests only: the port to connect to instead of 443 (the URL itself must be on 443). */
  port?: number;
}

const result = (
  problem: ReachableResult['problem'],
  status: number | null = null,
): ReachableResult => ({ reachable: problem === null, status, problem });

/** A socket lookup that only ever answers with the address already checked. */
const pinned = (checked: ResolvedAddress): LookupFunction =>
  ((
    _host: string,
    options: { all?: boolean },
    callback: (
      error: Error | null,
      address: string | ResolvedAddress[],
      family?: number,
    ) => void,
  ) => {
    if (options?.all) callback(null, [checked]);
    else callback(null, checked.address, checked.family);
  }) as unknown as LookupFunction;

/** One GET. Never throws. */
export async function checkReachable(
  raw: string,
  options: ReachableOptions = {},
): Promise<ReachableResult> {
  const lookup = options.lookup ?? (dnsLookup as unknown as WebhookLookup);
  const isAllowed = options.isAllowed ?? isPublicAddress;
  const send = options.request ?? https.request;
  const timeoutMs = options.timeoutMs ?? 5_000;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return result('refused_address');
  }
  if (
    url.protocol !== 'https:' ||
    url.port !== '' ||
    url.username ||
    url.password
  )
    return result('refused_address');
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  const started = Date.now();
  let timer: NodeJS.Timeout | undefined;
  const resolved = await Promise.race([
    (async (): Promise<ResolvedAddress[] | ReachableResult['problem']> => {
      const literal = isIP(host);
      let addresses: ResolvedAddress[];
      if (literal) addresses = [{ address: host, family: literal }];
      else
        try {
          addresses = await lookup(host, { all: true });
        } catch {
          return 'dns_failed';
        }
      if (addresses.length === 0) return 'dns_failed';
      if (!addresses.every(({ address }) => isAllowed(address)))
        return 'refused_address';
      return addresses;
    })(),
    new Promise<'timeout'>((settle) => {
      timer = setTimeout(() => settle('timeout'), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
  if (!Array.isArray(resolved)) return result(resolved);
  const target = resolved[0]!;
  const remaining = timeoutMs - (Date.now() - started);
  if (remaining <= 0) return result('timeout');
  return new Promise<ReachableResult>((done) => {
    let settled = false;
    let outgoing: ClientRequest | undefined;
    const finish = (outcome: ReachableResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      outgoing?.destroy();
      done(outcome);
    };
    const limit = setTimeout(() => finish(result('timeout')), remaining);
    try {
      outgoing = send(
        {
          host,
          port: options.port ?? 443,
          path: `${url.pathname}${url.search}`,
          method: 'GET',
          agent: false,
          lookup: pinned(target),
          servername: isIP(host) ? undefined : host,
          headers: { host: url.host, 'user-agent': 'TipMe-Review/1' },
        },
        (response) => {
          const status = response.statusCode ?? null;
          response.destroy();
          if (status !== null && status >= 300 && status < 400)
            finish(result('redirect', status));
          else if (status !== null && status >= 200 && status < 300)
            finish(result(null, status));
          else finish(result('http_status', status));
        },
      );
    } catch {
      finish(result('connection_failed'));
      return;
    }
    outgoing.on('error', () => finish(result('connection_failed')));
    outgoing.end();
  });
}
