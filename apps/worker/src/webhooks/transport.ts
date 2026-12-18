import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http';
import { isIP, type LookupFunction } from 'node:net';
import {
  WEBHOOK_RESPONSE_KEEP_BYTES,
  WEBHOOK_TIMEOUT_MS,
} from '@tipme/contracts';
import {
  isPublicAddress,
  type ResolvedAddress,
  type WebhookAttemptOutcome,
  type WebhookLookup,
} from '@tipme/database';

/*
 * The one way the worker sends a developer's webhook (public API step 5; spec "Webhooks", Safety).
 * The name is resolved once, here; every address must be public, or nothing is sent; the connection
 * goes to the address that was checked (the socket's own lookup answers with it), so a name that
 * changes its answer between the check and the connect can't reach an internal address. Only port
 * 443 is ever reached, so the worker can't be used to scan other ports. No redirect is followed, the
 * whole try (the lookup included) has one time limit, and at most the first 1 KB of the answer is read.
 */

export interface WebhookRequest {
  /** The endpoint's registered `https` URL. */
  url: string;
  body: string;
  /** `TipMe-Signature`, `TipMe-Event-Id`, `TipMe-Webhook-Version`. */
  headers: Record<string, string>;
}

export interface WebhookTransportOptions {
  /** The DNS lookup; `dns.promises.lookup` by default. */
  lookup?: WebhookLookup | undefined;
  /** Which resolved addresses may be reached; public ones only by default. Tests only widen it. */
  isAllowed?: ((address: string) => boolean) | undefined;
  /** `https.request` by default; tests pass `http.request` to reach a local receiver. */
  request?:
    | ((
        options: RequestOptions,
        callback: (response: IncomingMessage) => void,
      ) => ClientRequest)
    | undefined;
  timeoutMs?: number | undefined;
  keepBytes?: number | undefined;
  /**
   * Tests only: the port to connect to instead of 443, to reach a local receiver. The URL itself
   * must still be on port 443.
   */
  port?: number | undefined;
}

const failure = (
  error: WebhookAttemptOutcome['error'],
  statusCode: number | null = null,
  response: string | null = null,
): WebhookAttemptOutcome => ({ ok: false, statusCode, error, response });

/** The checked addresses, or why there are none. */
async function resolve(
  host: string,
  lookup: WebhookLookup,
  isAllowed: (address: string) => boolean,
): Promise<ResolvedAddress[] | 'dns_failed' | 'refused_address'> {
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
}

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
    // With `all` (Happy Eyeballs), a list; otherwise one address and its family.
    if (options?.all) callback(null, [checked]);
    else callback(null, checked.address, checked.family);
  }) as unknown as LookupFunction;

/** One try. Never throws: every way it can go is an outcome. */
export async function sendWebhook(
  request: WebhookRequest,
  options: WebhookTransportOptions = {},
): Promise<WebhookAttemptOutcome> {
  const lookup = options.lookup ?? (dnsLookup as unknown as WebhookLookup);
  const isAllowed = options.isAllowed ?? isPublicAddress;
  const send = options.request ?? https.request;
  const timeoutMs = options.timeoutMs ?? WEBHOOK_TIMEOUT_MS;
  const keepBytes = options.keepBytes ?? WEBHOOK_RESPONSE_KEEP_BYTES;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return failure('connection_failed');
  }
  // Port 443 only (the URL parser drops the default port), as at registration.
  if (url.protocol !== 'https:' || url.port !== '')
    return failure('refused_address');
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  const started = Date.now();
  // The lookup counts against the same limit: a resolver that never answers is a timeout.
  let lookupTimer: NodeJS.Timeout | undefined;
  const checked = await Promise.race([
    resolve(host, lookup, isAllowed),
    new Promise<'timeout'>((settle) => {
      lookupTimer = setTimeout(() => settle('timeout'), timeoutMs);
    }),
  ]).finally(() => clearTimeout(lookupTimer));
  if (typeof checked === 'string') return failure(checked);
  const target = checked[0]!;
  const remaining = timeoutMs - (Date.now() - started);
  if (remaining <= 0) return failure('timeout');
  const body = Buffer.from(request.body, 'utf8');
  return new Promise<WebhookAttemptOutcome>((done) => {
    let settled = false;
    const finish = (outcome: WebhookAttemptOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(outcome);
    };
    let outgoing: ClientRequest;
    const timer = setTimeout(() => {
      finish(failure('timeout'));
      outgoing?.destroy();
    }, remaining);
    try {
      outgoing = send(
        {
          host,
          port: options.port ?? 443,
          path: `${url.pathname}${url.search}`,
          method: 'POST',
          // A fresh connection to the checked address: never a pooled socket to another one.
          agent: false,
          lookup: pinned(target),
          // TLS checks the certificate against the name, not the address.
          servername: isIP(host) ? undefined : host,
          headers: {
            ...request.headers,
            host: url.host,
            'content-type': 'application/json',
            'content-length': String(body.length),
            'user-agent': 'TipMe-Webhooks/1',
          },
        },
        (response) => {
          const statusCode = response.statusCode ?? null;
          const chunks: Buffer[] = [];
          let kept = 0;
          const settle = () => {
            const text = Buffer.concat(chunks).toString('utf8');
            if (statusCode !== null && statusCode >= 300 && statusCode < 400)
              finish(failure('redirect', statusCode, text));
            else if (
              statusCode !== null &&
              statusCode >= 200 &&
              statusCode < 300
            )
              finish({ ok: true, statusCode, error: null, response: text });
            else finish(failure('http_status', statusCode, text));
            response.destroy();
          };
          response.on('data', (chunk: Buffer) => {
            if (kept < keepBytes) {
              const part = chunk.subarray(0, keepBytes - kept);
              chunks.push(part);
              kept += part.length;
            }
            // Enough read: the rest is never downloaded.
            if (kept >= keepBytes) settle();
          });
          response.on('end', settle);
          response.on('error', settle);
        },
      );
    } catch {
      finish(failure('connection_failed'));
      return;
    }
    outgoing.on('error', () => finish(failure('connection_failed')));
    outgoing.end(body);
  });
}
