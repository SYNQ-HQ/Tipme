import {
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_PLANS,
  type ApiKeyMode,
  type ApiKeyView,
  type AppFeeLine,
  type OAuthAppInput,
  type OAuthAppView,
  type RequestLogRow,
  type WebhookDeliveryView,
  type WebhookEndpointView,
} from '@tipme/contracts';
import { say } from '~/ui/toast';
import type { DemoAnswer, DemoPart } from '../answer';
import recorded from '../data/me.json';
import { onRecord } from './tips';

// Developers, acted out in memory until the demo is left. Nothing here could be taken for a working key
// or secret: each says what it is.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (ms: number) => onRecord(Date.now() - ms);
const inA = (ms: number) => onRecord(Date.now() + ms);
/** An id as the API writes them: its kind, then 24 letters and figures. */
const idOf = (kind: string, n: number | string) =>
  `${kind}_demo${String(n).padStart(20, '0')}`;

type Key = ApiKeyView;
type Hook = WebhookEndpointView;
type App = OAuthAppView;

const key = (n: number, more: Partial<Key>): Key => ({
  id: idOf('key', n),
  name: 'Website',
  mode: 'test',
  kind: 'secret',
  prefix: 'tm_test_demo_',
  last4: String(n).padStart(4, '0'),
  scopes: ['pages:read', 'checkouts:write', 'tips:read'],
  allowedOrigins: [],
  returnUrls: [],
  status: 'active',
  createdAt: ago(20 * DAY),
  lastUsedAt: null,
  pausedUntil: null,
  expiresAt: null,
  revokedAt: null,
  ...more,
});
const hook = (n: number, more: Partial<Hook>): Hook => ({
  id: idOf('we', n),
  mode: 'test',
  url: 'https://bookings.example.com/tipme',
  events: ['*'],
  description: null,
  enabled: true,
  disabledReason: null,
  disabledAt: null,
  secretLast4: String(n).padStart(4, '0'),
  previousSecretUntil: null,
  createdAt: ago(18 * DAY),
  ...more,
});
const app = (id: string, more: Partial<App>): App => ({
  clientId: idOf('app', id),
  name: '',
  logoUploadId: null,
  kind: 'server',
  website: 'https://bookings.example.com',
  privacyUrl: 'https://bookings.example.com/privacy',
  redirectUris: ['https://bookings.example.com/connected'],
  returnUrls: [],
  scopes: ['pages:read', 'checkouts:write'],
  description: '',
  reviewState: 'draft',
  reviewNote: null,
  reviewSentAt: null,
  reviewReason: null,
  reviewedAt: null,
  suspendedAt: null,
  pendingRevision: null,
  rejectedRevision: null,
  secretLast4: null,
  secretMadeAt: null,
  previousSecretUntil: null,
  webhooks: { test: null, live: null },
  connections: { live: 0, test: 0 },
  createdAt: ago(40 * DAY),
  fee: { kind: 'none' },
  feesOpen: true,
  ownerOnCollect: true,
  ...more,
});

const fresh = () => ({
  /** Numbers what is made here. */
  made: 100,
  keys: [
    key(1, { name: 'Bookings site', lastUsedAt: ago(12 * MINUTE) }),
    key(2, {
      name: 'Tip button on my blog',
      kind: 'publishable',
      scopes: ['pages:read', 'checkouts:write'],
      allowedOrigins: ['https://blog.example.com'],
      returnUrls: ['https://blog.example.com/thanks'],
      lastUsedAt: ago(26 * HOUR),
      createdAt: ago(9 * DAY),
    }),
    key(3, {
      name: 'First try',
      status: 'revoked',
      createdAt: ago(24 * DAY),
      revokedAt: ago(19 * DAY),
    }),
  ],
  hooks: [
    hook(1, { description: 'Bookings server' }),
    hook(2, {
      url: 'https://old.example.com/hooks',
      events: ['tip.paid', 'tip.refunded'],
      enabled: false,
      disabledReason: 'failing',
      disabledAt: ago(2 * DAY),
    }),
  ],
  sent: {
    [idOf('we', 1)]: [
      delivery(1, 'tip.paid', 14 * MINUTE),
      delivery(2, 'checkout.paid', 15 * MINUTE),
      delivery(3, 'checkout.expired', 5 * HOUR, {
        status: 'pending',
        attempts: 3,
        lastStatusCode: 500,
        lastResponse: 'Something went wrong on the bookings server.',
        nextAttemptAt: inA(40 * MINUTE),
      }),
      delivery(4, 'tip.paid', 3 * DAY),
    ],
    [idOf('we', 2)]: [
      delivery(5, 'tip.paid', 2 * DAY, {
        status: 'failed',
        attempts: 9,
        lastStatusCode: null,
        lastError: 'timeout',
        lastResponse: null,
      }),
    ],
  } as Record<string, WebhookDeliveryView[]>,
  apps: [
    app('Bookings', {
      name: 'Bridal Bookings',
      fee: { kind: 'percent', bps: 250 },
      reviewState: 'reviewed',
      reviewNote: 'Stylists take bookings, and brides tip on the day.',
      reviewedAt: ago(30 * DAY),
      secretLast4: '0001',
      secretMadeAt: ago(40 * DAY),
      connections: { live: 42, test: 3 },
    }),
    app('Stories', {
      name: 'Owambe Stories',
      kind: 'public',
      createdAt: ago(3 * DAY),
    }),
  ],
  takenMinor: 0n,
});

function delivery(
  n: number,
  eventType: string,
  when: number,
  more: Partial<WebhookDeliveryView> = {},
): WebhookDeliveryView {
  return {
    id: idOf('whd', n),
    eventId: idOf('evt', n),
    eventType,
    status: 'succeeded',
    attempts: 1,
    lastAttemptAt: ago(when),
    lastStatusCode: 200,
    lastError: null,
    lastResponse: 'ok',
    nextAttemptAt: null,
    createdAt: ago(when),
    ...more,
  };
}

let state: ReturnType<typeof fresh> | null = null;
const now = () => (state ??= fresh());
const next = () => (now().made += 1);

/* ---------- the request log ---------- */

const ASKED: [string, string, number, number][] = [
  ['POST', '/v1/checkouts', 201, 184],
  ['GET', '/v1/checkouts/:id', 200, 41],
  ['GET', '/v1/tips', 200, 63],
  ['GET', '/v1/me', 200, 28],
  ['POST', '/v1/checkouts', 422, 22],
  ['GET', '/v1/balance', 403, 17],
  ['GET', '/v1/tips/:id', 200, 35],
  ['GET', '/v1/events', 200, 58],
  ['GET', '/v1/tips/:id', 404, 19],
  ['GET', '/v1/pages/:handle', 200, 31],
  ['GET', '/v1/payouts', 500, 902],
];
const TEST_CALLS = 126;
/** Live calls are the app's own: this account has no live key until one is made. */
const LIVE_CALLS = 38;

function calls(mode: ApiKeyMode): RequestLogRow[] {
  const [site, blog] = now().keys;
  const booker = now().apps[0];
  return Array.from(
    { length: mode === 'test' ? TEST_CALLS : LIVE_CALLS },
    (_, i): RequestLogRow => {
      const [method, route, status, durationMs] = ASKED[i % ASKED.length]!;
      const by = i % 5 === 3 ? blog : site;
      return {
        at: ago(12 * MINUTE + i * 5 * HOUR),
        method,
        route,
        // The one fault of TipMe's own is an old one.
        status: status === 500 && i > 11 ? 200 : status,
        requestId: idOf('req', (mode === 'live' ? 5000 : 1000) + i),
        durationMs: durationMs + (i % 7),
        key:
          mode === 'test' && by
            ? { id: by.id, name: by.name, kind: by.kind, last4: by.last4 }
            : null,
        app:
          mode === 'live' && booker
            ? { id: booker.clientId, name: booker.name }
            : null,
      };
    },
  );
}
const PAGE = 50;
const WINDOWS: Record<string, number> = { today: DAY, '7d': 7 * DAY };
function found(query: URLSearchParams) {
  const from = ago(WINDOWS[query.get('window') ?? ''] ?? 30 * DAY);
  const [status, id, route, by] = ['status', 'requestId', 'route', 'key'].map(
    (name) => query.get(name),
  );
  return calls(modeOf(query)).filter(
    (row) =>
      row.at >= from &&
      (!status || String(row.status)[0] === status[0]) &&
      (!id || row.requestId === id) &&
      (!route || row.route === route) &&
      (!by || row.key?.id === by),
  );
}
const modeOf = (query: URLSearchParams): ApiKeyMode =>
  query.get('mode') === 'live' ? 'live' : 'test';

/* ---------- what the app earned ---------- */

const TIPPED: [string, number, AppFeeLine['state']][] = [
  ['tobi', 2_000_000, 'waiting'],
  ['chiamaka', 3_000_000, 'waiting'],
  ['yemi', 1_500_000, 'held'],
  ['tobi', 1_000_000, 'ready'],
  ['halima', 500_000, 'refunded'],
  ['ngozi', 1_000_000, 'charged_back'],
];
const lines = Array.from({ length: 27 }, (_, i): AppFeeLine => {
  const [handle, tip, was] = TIPPED[i % TIPPED.length]!;
  const state = i < TIPPED.length ? was : 'ready';
  const fee = tip / 40;
  const cost = Math.round(fee * 0.015);
  return {
    tip: `demo-fee-${i}`,
    handle,
    tipMinor: String(tip),
    feeMinor: String(fee),
    processingMinor: String(cost),
    netMinor: String(state === 'charged_back' ? -fee : fee - cost),
    state,
    at: '',
    changedAt: null,
  };
});
const dated = (from: number, to: number) =>
  lines.slice(from, to).map((line, i) => ({
    ...line,
    at: ago(3 * HOUR + (from + i) * 19 * HOUR),
  }));
const sum = (...states: AppFeeLine['state'][]) =>
  lines
    .filter((line) => states.includes(line.state))
    .reduce((all, line) => all + BigInt(line.netMinor), 0n);
const FEE_MINOR = 5_000n;
const MINIMUM_MINOR = 200_000n;
const BANK = { name: 'Pretend bank', last4: '0000' };
const FEES_PER_PAGE = 20;
const readyMinor = () =>
  sum('ready', 'refunded', 'charged_back') - now().takenMinor;

/* ---------- answers ---------- */

const refuse = (status: number, code: string, more = {}): DemoAnswer => ({
  status,
  error: { code, ...more },
});
const GONE = refuse(404, 'NOT_FOUND');
const wrong = (...fields: string[]) =>
  refuse(400, 'VALIDATION_FAILED', { fields });
const isHttps = (address: unknown) =>
  typeof address === 'string' && /^https:\/\/[^\s/]+\.[^\s/]+/.test(address);
const codeSent = () => {
  say('In the demo, any 6 digits work as the code.');
  return { data: { sent: true } };
};
const newKey = (more: Partial<Key>) => {
  const n = next();
  const mode = more.mode ?? 'test';
  const made = key(n, {
    ...more,
    prefix: `tm_${mode}_demo_`,
    createdAt: ago(0),
    lastUsedAt: null,
  });
  now().keys.unshift(made);
  return {
    ...made,
    key: `tm_${mode}_demo_this_is_not_a_real_key_${made.last4}`,
  };
};
const newSecret = () => {
  const last4 = String(next()).padStart(4, '0');
  return { last4, secret: `tm_whsec_demo_not_a_real_secret_${last4}` };
};
const newClientSecret = () => {
  const last4 = String(next()).padStart(4, '0');
  return { last4, secret: `tm_app_demo_not_a_real_secret_${last4}` };
};
const hookOf = (id = '') => now().hooks.find((one) => one.id === id);
const appOf = (id = '') => now().apps.find((one) => one.clientId === id);

/** The form's fields on an app, and the secret each new webhook address got. */
function fill(one: App, form: OAuthAppInput) {
  const bad = (
    [
      ['name', form.name.trim() !== ''],
      ['website', isHttps(form.website)],
      ['privacyUrl', isHttps(form.privacyUrl)],
      ['redirectUris', form.redirectUris.length > 0],
      ['scopes', form.scopes.length > 0],
      ['webhookUrlTest', !form.webhookUrlTest || isHttps(form.webhookUrlTest)],
      ['webhookUrlLive', !form.webhookUrlLive || isHttps(form.webhookUrlLive)],
    ] as const
  ).flatMap(([field, ok]) => (ok ? [] : [field]));
  if (bad.length) return { refused: wrong(...bad) };
  const webhookSecrets: { test?: string; live?: string } = {};
  const webhooks = { ...one.webhooks };
  for (const mode of ['test', 'live'] as const) {
    const url = mode === 'test' ? form.webhookUrlTest : form.webhookUrlLive;
    if (!url) webhooks[mode] = null;
    else if (url !== webhooks[mode]?.url) {
      const { last4, secret } = newSecret();
      webhooks[mode] = { url, secretLast4: last4 };
      webhookSecrets[mode] = secret;
    }
  }
  Object.assign(one, {
    name: form.name,
    website: form.website,
    privacyUrl: form.privacyUrl,
    redirectUris: form.redirectUris,
    returnUrls: form.returnUrls,
    scopes: form.scopes,
    webhooks,
    ...(form.fee ? { fee: form.fee } : {}),
  });
  return { webhookSecrets };
}

const BASE = '\\/v1\\/me\\/developer';
const at = (path: string) => new RegExp(`^${BASE}${path}$`);
const HOOK = '\\/webhook-endpoints\\/(\\w+)';
const APP = '\\/apps\\/(app_\\w+)';

export const developers: DemoPart = {
  reset: () => {
    state = null;
  },
  routes: [
    [
      'GET',
      at('\\/overview'),
      () => ({
        data: {
          modes: { test: true, live: true },
          oauthApps: true,
          steps: {
            testKey: true,
            testCall: true,
            testCheckoutPaid: true,
            testEndpoint: now().hooks.some((one) => one.mode === 'test'),
            liveKey: now().keys.some(
              (one) => one.mode === 'live' && one.status === 'active',
            ),
          },
        },
      }),
    ],
    [
      'GET',
      at('\\/keys'),
      ({ query }) => ({
        data: now().keys.filter((one) => one.mode === modeOf(query)),
      }),
    ],
    ['POST', at('\\/keys\\/code'), codeSent],
    [
      'POST',
      at('\\/keys'),
      ({ body }) => {
        const { emailCode: _code, ...form } = body;
        void _code;
        return { status: 201, data: newKey(form as Partial<Key>) };
      },
    ],
    [
      'POST',
      at('\\/keys\\/(\\w+)\\/roll'),
      ({ match, body }) => {
        const old = now().keys.find((one) => one.id === match[1]);
        if (!old) return GONE;
        const { name, mode, kind, scopes, allowedOrigins, returnUrls } = old;
        if (body.old === 'stop_now')
          Object.assign(old, { status: 'revoked', revokedAt: ago(0) });
        else Object.assign(old, { status: 'expiring', expiresAt: inA(DAY) });
        const made = newKey({
          name,
          mode,
          kind,
          scopes,
          allowedOrigins,
          returnUrls,
        });
        return { status: 201, data: { ...made, previous: old } };
      },
    ],
    [
      'DELETE',
      at('\\/keys\\/(\\w+)'),
      ({ match }) => {
        const old = now().keys.find((one) => one.id === match[1]);
        if (!old) return GONE;
        Object.assign(old, {
          status: 'revoked',
          expiresAt: null,
          revokedAt: ago(0),
        });
        return { data: null };
      },
    ],
    [
      'GET',
      at('\\/webhook-endpoints'),
      ({ query }) => ({
        data: now().hooks.filter((one) => one.mode === modeOf(query)),
      }),
    ],
    [
      'POST',
      at('\\/webhook-endpoints'),
      ({ body }) => {
        if (!isHttps(body.url)) return wrong('url');
        const { last4, secret } = newSecret();
        const made = hook(next(), {
          ...(body as Partial<Hook>),
          secretLast4: last4,
          createdAt: ago(0),
        });
        now().hooks.unshift(made);
        return { status: 201, data: { ...made, secret } };
      },
    ],
    [
      'PATCH',
      at(HOOK),
      ({ match, body }) => {
        const one = hookOf(match[1]);
        if (!one) return GONE;
        if ('url' in body && !isHttps(body.url)) return wrong('url');
        Object.assign(one, body);
        if ('description' in body) one.description ||= null;
        if ('enabled' in body)
          Object.assign(one, {
            disabledReason: null,
            disabledAt: body.enabled ? null : ago(0),
          });
        return { data: { ...one } };
      },
    ],
    [
      'DELETE',
      at(HOOK),
      ({ match }) => {
        now().hooks = now().hooks.filter((one) => one.id !== match[1]);
        return { data: null };
      },
    ],
    [
      'POST',
      at(`${HOOK}\\/roll-secret`),
      ({ match }) => {
        const one = hookOf(match[1]);
        if (!one) return GONE;
        const { last4, secret } = newSecret();
        one.secretLast4 = last4;
        one.previousSecretUntil = inA(DAY);
        return { data: { ...one, secret } };
      },
    ],
    [
      'GET',
      at(`${HOOK}\\/deliveries`),
      ({ match }) => ({ data: now().sent[match[1] ?? ''] ?? [] }),
    ],
    [
      'POST',
      at(`${HOOK}\\/test-event`),
      ({ match }) => {
        const one = hookOf(match[1]);
        if (!one) return GONE;
        if (!one.enabled) return refuse(409, 'WEBHOOK_ENDPOINT_DISABLED');
        const ping = delivery(next(), 'ping', 0);
        now().sent[one.id] = [ping, ...(now().sent[one.id] ?? [])];
        return { data: ping };
      },
    ],
    [
      'POST',
      at(`${HOOK}\\/deliveries\\/(\\w+)\\/resend`),
      ({ match }) => {
        const again = now().sent[match[1] ?? '']?.find(
          (one) => one.id === match[2],
        );
        if (!again) return GONE;
        Object.assign(again, {
          status: 'succeeded',
          attempts: again.attempts + 1,
          lastAttemptAt: ago(0),
          lastStatusCode: 200,
          lastError: null,
          lastResponse: 'ok',
          nextAttemptAt: null,
        });
        return { data: again };
      },
    ],
    [
      'GET',
      at('\\/requests\\/summary'),
      ({ query }) => {
        const all = calls(modeOf(query));
        return {
          data: {
            calls: all.length,
            refused: all.filter((row) => row.status >= 400 && row.status < 500)
              .length,
            errors: all.filter((row) => row.status >= 500).length,
          },
        };
      },
    ],
    [
      'GET',
      at('\\/requests'),
      ({ query }) => {
        const all = found(query);
        const from = Number((query.get('cursor') ?? '0').split('_')[0]);
        const to = from + PAGE;
        return {
          data: {
            requests: all.slice(from, to),
            nextCursor: to < all.length ? `${to}_0` : null,
          },
        };
      },
    ],
    [
      'GET',
      at('\\/usage'),
      ({ query }) => {
        const mode = modeOf(query);
        const live = mode === 'live';
        const active = (kind: Key['kind']) =>
          now().keys.filter(
            (one) =>
              one.mode === 'live' &&
              one.kind === kind &&
              one.status === 'active',
          ).length;
        return {
          data: {
            mode,
            plan: recorded['/v1/me/profile'].data.plan,
            plans: Object.fromEntries(
              DEVELOPER_PLANS.map((plan) => [
                plan,
                DEVELOPER_LIMIT_DEFAULTS[plan],
              ]),
            ),
            testRequestsPerMinute: 60,
            testWebhookEndpoints: 5,
            thisMinute: live
              ? { secret: 0, publishable: 0 }
              : { secret: 4, publishable: 1 },
            today: live ? { secret: 5, publishable: 0 } : null,
            todayResetsAt: live ? onRecord(nextUtcDay()) : null,
            checkoutsThisHour: live ? 1 : 0,
            liveSecretKeys: active('secret'),
            livePublishableKeys: active('publishable'),
            webhookEndpoints: now().hooks.filter((one) => one.mode === mode)
              .length,
            monthCalls: calls(mode).length,
          },
        };
      },
    ],
    [
      'GET',
      at('\\/apps'),
      () => ({
        data: {
          apps: now().apps,
          deleted: [],
          plan: 'pro',
          limit: DEVELOPER_LIMIT_DEFAULTS.pro.oauth_apps,
        },
      }),
    ],
    [
      'PUT',
      at('\\/apps\\/logo'),
      () => {
        say('In the demo, your logo isn’t kept.');
        return { data: { id: 'demo-logo' } };
      },
    ],
    [
      'POST',
      at('\\/apps'),
      ({ body }) => {
        const form = body as unknown as OAuthAppInput;
        const made = app(String(next()), {
          kind: form.kind,
          createdAt: ago(0),
        });
        const { refused, webhookSecrets } = fill(made, form);
        if (refused) return refused;
        const { last4, secret } = newClientSecret();
        const server = made.kind === 'server';
        if (server)
          Object.assign(made, { secretLast4: last4, secretMadeAt: ago(0) });
        now().apps.push(made);
        return {
          status: 201,
          data: {
            app: { ...made },
            clientSecret: server ? secret : null,
            webhookSecrets,
          },
        };
      },
    ],
    [
      'GET',
      at(APP),
      ({ match }) => {
        const one = appOf(match[1]);
        return one ? { data: { ...one } } : GONE;
      },
    ],
    [
      'PATCH',
      at(APP),
      ({ match, body }) => {
        const one = appOf(match[1]);
        if (!one) return GONE;
        const { refused, webhookSecrets } = fill(
          one,
          body as unknown as OAuthAppInput,
        );
        return (
          refused ?? {
            data: { app: { ...one }, clientSecret: null, webhookSecrets },
          }
        );
      },
    ],
    [
      'DELETE',
      at(APP),
      ({ match, body }) => {
        const one = appOf(match[1]);
        if (!one || one.name !== body.name) return wrong('name');
        now().apps = now().apps.filter((other) => other !== one);
        return { data: null };
      },
    ],
    [
      'POST',
      at(`${APP}\\/roll-secret`),
      ({ match, body }) => {
        const one = appOf(match[1]);
        if (!one) return GONE;
        const { last4, secret } = newClientSecret();
        Object.assign(one, {
          secretLast4: last4,
          secretMadeAt: ago(0),
          previousSecretUntil: body.keepOld ? inA(DAY) : null,
        });
        return {
          data: { app: { ...one }, clientSecret: secret, webhookSecrets: {} },
        };
      },
    ],
    [
      'POST',
      at(`${APP}\\/review`),
      ({ match, body }) => {
        const one = appOf(match[1]);
        if (!one) return GONE;
        Object.assign(one, {
          reviewState: 'under',
          reviewNote: body.note,
          reviewSentAt: ago(0),
        });
        return { data: { ...one } };
      },
    ],
    [
      'GET',
      at(`${APP}\\/earnings`),
      ({ match }) => {
        const earned = match[1] === idOf('app', 'Bookings');
        const waiting = sum('waiting');
        const held = sum('held');
        const minor = (amount: bigint) => String(earned ? amount : 0n);
        return {
          data: {
            open: true,
            readyMinor: minor(readyMinor()),
            waitingMinor: minor(waiting),
            heldMinor: minor(held),
            balanceMinor: minor(readyMinor() + waiting + held),
            belowZero: false,
            currency: 'NGN',
            minimumMinor: String(MINIMUM_MINOR),
            withdrawalFeeMinor: String(FEE_MINOR),
            payout: {
              ready: true,
              setupNeeded: false,
              bank: { ...BANK, accountName: 'Adaeze Okon' },
            },
            latest: earned ? dated(0, 6) : [],
            belowZeroCause: null,
            held: earned ? { feeMinor: String(held), handle: 'yemi' } : null,
            returned: null,
          },
        };
      },
    ],
    [
      'GET',
      at(`${APP}\\/earnings\\/fees`),
      ({ match, query }) => {
        if (match[1] !== idOf('app', 'Bookings'))
          return { data: { lines: [], nextCursor: null } };
        const from = Number(query.get('cursor') ?? 0);
        const to = from + FEES_PER_PAGE;
        return {
          data: {
            lines: dated(from, to),
            nextCursor: to < lines.length ? String(to) : null,
          },
        };
      },
    ],
    [
      'POST',
      at(`${APP}\\/earnings\\/withdrawals`),
      ({ body }) => {
        const amount = BigInt(String(body.amountMinor));
        if (!body.pin) return refuse(400, 'WITHDRAWAL_PIN_REQUIRED');
        if (amount < MINIMUM_MINOR || amount > readyMinor())
          return refuse(409, 'INSUFFICIENT_BALANCE');
        now().takenMinor += amount;
        const n = next();
        return {
          status: 201,
          data: {
            payoutId: `demo-payout-${n}`,
            reference: `DEMO-${n}`,
            amountMinor: String(amount),
            feeMinor: String(FEE_MINOR),
            arrivesMinor: String(amount - FEE_MINOR),
            bank: BANK,
          },
        };
      },
    ],
    // Her own page, as a supporter reads it: the tip button asks whether it takes tips.
    [
      'GET',
      /^\/v1\/profiles\/adaeze$/,
      () => {
        const { handle, displayName, role, tipAmounts, plan } =
          recorded['/v1/me/profile'].data;
        return {
          data: {
            handle,
            displayName,
            role,
            tipAmounts,
            plan,
            acceptingTips: true,
            tippingOpen: true,
          },
        };
      },
    ],
  ],
};

/** The daily limit starts again at midnight UTC. */
function nextUtcDay() {
  const today = new Date();
  return Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate() + 1,
  );
}
