import type {
  ApiKeyMode,
  DeveloperOverview,
  DeveloperPlan,
  WebhookDeliveryView,
} from '@tipme/contracts';
import {
  CODE_EXPIRED_WORDS,
  lockedWords,
  tooManyCodesWords,
} from '../email-code-words.ts';
import { dateTimeOf, dayKey, timeOf } from '../lagos-time.ts';

// The developer dashboard's words (public API step 6b), copied from the boards D1–D5 (artifact
// WuaZC9HXBo6ezBisVDKGG3, #/developers) and fitted to what the step 6a routes answer. Where the
// board is silent the words are the smallest that say what happened; the PR lists each one.
// Relative imports only: node --test reads this file.

const ZONE = 'Africa/Lagos';

/** All of a key the dashboard ever shows again: `tm_live_sk_••••h3Kd` (board D2 notes). */
export const maskKey = (prefix: string, last4: string) =>
  `${prefix}••••${last4}`;

/**
 * A webhook signing secret as the endpoint page shows it: `tm_whsec_••••Ab9z`, or the dots alone
 * while its last 4 isn't known (review of #545). The board's prefix; never the secret.
 */
export const maskSecret = (last4: string | null) =>
  `tm_whsec_••••${last4 ?? ''}`;

/** When a turned-off endpoint went off (review of #545), or null: on, or turned off before 19 Dec. */
export function offSince(
  e: { enabled: boolean; disabledAt: string | null },
  now: Date = new Date(),
): string | null {
  return !e.enabled && e.disabledAt ? whenAt(e.disabledAt, now) : null;
}

/** 12 Dec 2026 (board D2 "Made …"). */
export const madeOn = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: ZONE,
  });

/** Today, 10:41 · Yesterday, 18:20 · 15 Dec 2026, 13:05 · Not used yet (board D2, D3). */
export function whenUsed(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'Not used yet';
  return whenAt(iso, now);
}

/** Today, 10:41 · Yesterday, 18:20 · 15 Dec 2026, 13:05: a past or coming moment, Lagos time. */
export function whenAt(iso: string, now: Date = new Date()): string {
  const day = dayKey(iso);
  if (day === dayKey(now.toISOString())) return `Today, ${timeOf(iso)}`;
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString();
  if (day === dayKey(yesterday)) return `Yesterday, ${timeOf(iso)}`;
  return dateTimeOf(iso);
}

/** 17 Dec, 11:04:12 (board D4's Time column). */
export function logTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: ZONE,
  });
  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: ZONE,
  });
  return `${date}, ${time}`;
}

const PLAN_NAMES: Record<DeveloperPlan, string> = {
  free: 'Free',
  pro: 'Pro',
  business_pro: 'Business Pro',
};
export const planName = (plan: DeveloperPlan) => PLAN_NAMES[plan];

export const modeName = (mode: ApiKeyMode) =>
  mode === 'live' ? 'Live' : 'Test';

/** "All events", or the names chosen (board D3 rows). */
export const eventsLabel = (events: readonly string[]) =>
  events.length === 1 && events[0] === '*' ? 'All events' : events.join(', ');

/** The URL without its scheme (board D3's endpoint head and secret sheet). */
export const hostPath = (url: string) => url.replace(/^https?:\/\//, '');

const DELIVERY_ERROR_WORDS: Record<string, string> = {
  timeout: 'No answer in 10 seconds',
  refused_address: 'Address not allowed',
  dns_failed: 'Name not found',
  connection_failed: 'Couldn’t connect',
  redirect: 'Answered with a redirect',
  endpoint_disabled: 'Endpoint turned off',
};

/** The status code, or fixed words when there was none (board D3 notes). */
export function lastAnswer(
  d: Pick<WebhookDeliveryView, 'lastStatusCode' | 'lastError'>,
): string {
  if (d.lastStatusCode !== null) return String(d.lastStatusCode);
  if (d.lastError && DELIVERY_ERROR_WORDS[d.lastError])
    return DELIVERY_ERROR_WORDS[d.lastError]!;
  return '—';
}

export type TagTone = 'ok' | 'warn' | 'bad' | 'p' | 'k';

export function deliveryTag(status: WebhookDeliveryView['status']): {
  tone: TagTone;
  text: string;
  dot: boolean;
} {
  if (status === 'succeeded')
    return { tone: 'ok', text: 'Delivered', dot: false };
  if (status === 'pending')
    return { tone: 'warn', text: 'Retrying', dot: true };
  return { tone: 'bad', text: 'Failed', dot: false };
}

/** A delivery is tried up to 9 times; a test ping once (6a decision 6). */
export const triesOf = (
  d: Pick<WebhookDeliveryView, 'attempts' | 'eventType'>,
) => `${d.attempts} of ${d.eventType === 'ping' ? 1 : 9}`;

/** Board D4's answer tags: 2xx ok, 4xx warn, 5xx bad. */
export const statusTone = (code: number): TagTone =>
  code < 300 ? 'ok' : code < 500 ? 'warn' : 'bad';

/** Board D5's meters: warn from 80 %, bad once the cap is reached. */
export function meterTone(used: number, cap: number): '' | 'warn' | 'bad' {
  if (!cap) return '';
  if (used >= cap) return 'bad';
  return used >= cap * 0.8 ? 'warn' : '';
}

/** A count as the board writes it (1,284); one that couldn't be read is a dash. */
export const countOf = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('en-NG');

/** e••••@example.com (board D2.7). */
export function maskEmail(email: string | null): string {
  if (!email || !email.includes('@')) return 'your email';
  const [name, domain] = email.split('@');
  return `${(name ?? '').slice(0, 1)}••••@${domain}`;
}

/** One entry per line, trimmed, blank lines dropped (allowed websites, return URLs). */
export const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const STEP_ORDER = [
  'testKey',
  'testCall',
  'testCheckoutPaid',
  'testEndpoint',
  'liveKey',
] as const;

/**
 * Board D1's five steps from real data: each ticks on its own; `now` is the first not done (-1 when
 * all are), `count` how many are.
 */
export function stepsOf(steps: DeveloperOverview['steps']) {
  const done = STEP_ORDER.map((key) => steps[key]);
  return {
    done,
    now: done.indexOf(false),
    count: done.filter(Boolean).length,
  };
}

/** D1's say line: the board's four, and one per next step between them. */
export function sayFor(
  mode: ApiKeyMode,
  liveOpen: boolean,
  steps: DeveloperOverview['steps'],
): { before: string; em: string; after: string } {
  if (mode === 'live' && !liveOpen)
    return {
      before: 'The live API ',
      em: 'isn’t open yet',
      after: '. Test mode works now.',
    };
  if (mode === 'live')
    return {
      before: 'Live keys take ',
      em: 'real tips',
      after: ' on your own pages.',
    };
  const { now } = stepsOf(steps);
  switch (STEP_ORDER[now]) {
    case 'testKey':
      return {
        before: 'Build with test keys first. They ',
        em: 'never touch real money',
        after: '.',
      };
    case 'testCall':
      return {
        before: 'Your test key is made. Next, ',
        em: 'make your first call',
        after: '.',
      };
    case 'testCheckoutPaid':
      return {
        before: 'Your test key works. Next, ',
        em: 'pay a test checkout',
        after: '.',
      };
    case 'testEndpoint':
      return {
        before: 'Your test checkout was paid. Next, ',
        em: 'add a test endpoint',
        after: '.',
      };
    case 'liveKey':
      return liveOpen
        ? {
            before: 'Test mode works. Next, ',
            em: 'make a live key',
            after: '.',
          }
        : {
            before: 'Test mode works. Live keys come ',
            em: 'when the live API opens',
            after: '.',
          };
    default:
      return {
        before: 'Everything is set up. Test keys ',
        em: 'never touch real money',
        after: '.',
      };
  }
}

/** The first allowed website with a path, as the board names it ("Take off /checkout."). */
function pathIn(origins: string): string | null {
  for (const line of lines(origins)) {
    try {
      const url = new URL(line);
      const rest = `${url.pathname === '/' ? '' : url.pathname}${url.search}`;
      if (rest) return rest;
    } catch {
      // not an address at all: the plain words
    }
  }
  return null;
}

/** The make-a-key fields the server marked (`VALIDATION_FAILED` `fields`), in the board's words. */
export function keyFieldErrors(
  fields: readonly string[],
  mode: ApiKeyMode,
  origins = '',
): Partial<
  Record<
    'name' | 'scopes' | 'allowedOrigins' | 'returnUrls' | 'emailCode',
    string
  >
> {
  const out: ReturnType<typeof keyFieldErrors> = {};
  const has = (name: string) =>
    fields.some((f) => f === name || f.startsWith(`${name}.`));
  if (has('name')) out.name = 'Enter a name, up to 60 characters.';
  if (has('scopes')) out.scopes = 'Choose at least one scope.';
  if (has('allowedOrigins')) {
    const path = pathIn(origins);
    out.allowedOrigins = `Use only the start of the address, like https://shop.example.com.${path ? ` Take off ${path}.` : ''}`;
  }
  if (has('returnUrls'))
    out.returnUrls =
      mode === 'live'
        ? 'http://localhost works only on test keys. Use an https address.'
        : 'Use https addresses, or http://localhost, one per line, up to 10.';
  if (has('emailCode'))
    out.emailCode = 'Enter the 6-digit code we emailed you.';
  return out;
}

const URL_SHAPE =
  'Use an https address on the standard port (443). http and other ports aren’t allowed.';

/** An endpoint address refused (board D3.5, D3.6). */
export function endpointUrlError(code: string, reason?: string): string {
  if (
    code === 'WEBHOOK_URL_REFUSED' &&
    (reason === 'address' || reason === 'host')
  )
    return 'This address is on a private network. Use one on the public internet, or a tunnel that gives you a public https address.';
  if (code === 'WEBHOOK_URL_REFUSED' && reason === 'dns')
    return 'We couldn’t find that address. Check its spelling.';
  return URL_SHAPE;
}

export type Refused = {
  code: string;
  message?: string;
  availableFrom?: string;
  /** SIGN_IN_LOCKED or TOO_MANY_CODES from asking for a code: seconds until one can be asked for. */
  retryAfterSeconds?: number;
};

/**
 * A refusal in plain words: the brief's new ones, the code step's, and the API's own words for the
 * rest (step 6a's messages are already plain).
 */
export function refusal(
  r: Refused,
  ctx: { endsAt?: string | null } = {},
): string {
  switch (r.code) {
    case 'API_KEY_ROLL_RUNNING':
      return ctx.endsAt
        ? `A roll is already running for this key type. It ends ${dateTimeOf(ctx.endsAt)}.`
        : 'A roll is already running for this key type.';
    case 'LIVE_KEY_HELD':
      return r.availableFrom
        ? `Live keys and webhooks can be set up from ${dateTimeOf(r.availableFrom)}, 72 hours after your email changed.`
        : 'Live keys and webhooks can be set up 72 hours after your email changed.';
    case 'CODE_INVALID':
      return 'That code isn’t right. Check it, or send a new code.';
    case 'CODE_EXPIRED':
      return CODE_EXPIRED_WORDS;
    case 'SIGN_IN_LOCKED':
      return lockedWords(r.retryAfterSeconds);
    case 'TOO_MANY_CODES':
      return tooManyCodesWords(r.retryAfterSeconds);
    case 'NETWORK':
      return 'We couldn’t reach TipMe. Check your connection and try again.';
    case 'RATE_LIMITED':
      return 'Too many tries this minute. Wait a minute and try again.';
    default:
      return r.message ?? 'Something went wrong. Please try again.';
  }
}

export type LogFilters = {
  key: string;
  status: string;
  route: string;
  window: string;
  requestId: string;
};

/** `GET /v1/me/developer/requests` with the filters set, and the page before's cursor. */
export function requestLogPath(
  mode: ApiKeyMode,
  filters: LogFilters,
  cursor: string | null,
): string {
  const q = new URLSearchParams({ mode });
  if (filters.key) q.set('key', filters.key);
  if (filters.status) q.set('status', filters.status);
  if (filters.route) q.set('route', filters.route);
  q.set('window', filters.window || '7d');
  if (filters.requestId) q.set('requestId', filters.requestId);
  if (cursor) q.set('cursor', cursor);
  return `/v1/me/developer/requests?${q.toString()}`;
}
