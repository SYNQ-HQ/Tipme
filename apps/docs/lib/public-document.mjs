// The public OpenAPI file (docs/api/public-openapi.json) is generated from the API for machines; the
// reference shows it to people. This adds what the generator leaves out, without changing any route,
// field or rule: the public host, a plain title and description per route (the API file's own words
// win when it has them), and only the /v1 routes (the health checks are for monitoring, not callers).

import { errorResponses } from './operation-errors.mjs';

export const PUBLIC_HOST = 'https://open.usetipme.xyz';

/** Plain words per operation id; a route missing here still shows, titled by its method and path. */
export const OPERATION_TEXT = {
  'Me.me': {
    summary: 'Check a key and see its account',
    description:
      'Answers with the key you sent (its name, kind, scopes and last four characters), the mode (test or live), your handle and plan, and your request limits. Secret keys only. The first call in the quick start.',
  },
  'Pages.page': {
    summary: 'Read your tip page',
    description:
      "Your page's name, photo, link, currency, preset amounts, minimum amount and whether tipping is open: enough to draw your own button. Public data only. A key reads its own account's page. Secret or publishable keys.",
  },
  'Checkouts.create': {
    summary: 'Start a checkout',
    description:
      'Makes a checkout for your own tip page and answers with its url: send the supporter there to pay on TipMe’s page. With a test key it is a test checkout that moves no money; with a live key the supporter pays for real, and the payment starts only when they press Pay. An Idempotency-Key header is required, so a retry never makes a second checkout. Unpaid checkouts expire after 60 minutes. Each key may hold a limited number of open checkouts and make a limited number an hour, by plan. Secret or publishable keys.',
  },
  'Checkouts.read': {
    summary: 'Read a checkout',
    description:
      "A checkout's current status (pending, paying, paid, failed or expired), its amount and, once paid, its tip. Check it when the supporter comes back to your return URL: the return link alone never proves a payment. Secret keys only.",
  },
  'Tips.list': {
    summary: 'List your tips',
    description:
      'The paid tips on your own page, newest first by when the tip was made (not when it was paid, so a slow payment can land below newer tips; to see what is new, use GET /v1/events): amount, fee, business share and what you keep, in kobo as strings, with the status (paid, refunded or reversed). A test key lists test tips only, a live key live tips only. The supporter’s message comes only with the tips.messages:read scope. Pages of up to 100 (20 by default): pass next_cursor back as cursor for the next page. Secret keys with tips:read.',
  },
  'Tips.read': {
    summary: 'Read a tip',
    description:
      'One of your own tips by its tip_ id, as it stands now. A tip on another account, or from the other mode, is not found. Secret keys with tips:read.',
  },
  'Balance.read': {
    summary: 'Read your balance',
    description:
      'What you can withdraw now (available), what is still on its way to you (waiting) and what is held, in kobo as strings. Available can be below zero after a refund or chargeback. A test key reads the sum of its test tips. Secret keys with balance:read.',
  },
  'Payouts.list': {
    summary: 'List your payouts',
    description:
      'Your withdrawals, newest first, with their status (requested, processing, paid, failed or reversed), amount and fee. Bank details are never shown. Test mode has no payouts, so a test key gets an empty list. Secret keys with payouts:read.',
  },
  'Events.list': {
    summary: 'List your events',
    description:
      'The last 30 days of events on your account, newest first, each with its object as it stands now: use it to catch up on webhooks you missed, or to poll. Only the types whose objects your key may read are listed (tip events need tips:read, payout events payouts:read, checkout events checkouts:write). Live events are recorded only while your account holds a live key that is not revoked: revoke them all and nothing new is recorded from then on, except for checkouts you already made. Secret keys with events:read.',
  },
  'Events.read': {
    summary: 'Read an event',
    description:
      'One event by its evt_ id, from the last 30 days, with its object as it stands now. Secret keys with events:read.',
  },
};

const METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'patch',
  'head',
  'options',
  'trace',
];

/** The API file only marks the routes that need it; tools and examples need the header itself. */
/** The example shown; "Try it" sends a new one in its place. */
export const IDEMPOTENCY_KEY_EXAMPLE = 'order-1042-1';

const IDEMPOTENCY_KEY = {
  name: 'Idempotency-Key',
  in: 'header',
  required: true,
  description:
    'Your own key for this request, up to 255 characters. Send the same one when you try again.',
  schema: { type: 'string', minLength: 1, maxLength: 255 },
  example: IDEMPOTENCY_KEY_EXAMPLE,
};

/** Example bodies, by operation id, the same as the guides'. */
const REQUEST_EXAMPLE = {
  'Checkouts.create': { page: 'ada', amount: '500000', currency: 'NGN' },
};

/** A copy of `doc` ready for the reference; `doc` itself is not changed. */
export function publicDocument(doc) {
  const out = structuredClone(doc);
  out.servers = out.servers?.length ? out.servers : [{ url: PUBLIC_HOST }];
  if (typeof out.info?.description === 'string')
    out.info.description = out.info.description
      .replace(/\s*\(generated:[^)]*\)/gi, '')
      .trim();
  out.paths = Object.fromEntries(
    Object.entries(out.paths ?? {}).filter(([route]) =>
      route.startsWith('/v1/'),
    ),
  );
  for (const [route, item] of Object.entries(out.paths)) {
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      const words = OPERATION_TEXT[operation.operationId] ?? {};
      operation.summary ??= words.summary ?? `${method.toUpperCase()} ${route}`;
      operation.description ??= words.description ?? operation.summary;
      // Its own refusals by status, in place of the file's one "default".
      if (out.components?.schemas?.ErrorResponse && operation.responses) {
        delete operation.responses.default;
        Object.assign(operation.responses, errorResponses(operation));
      }
      const body = operation.requestBody?.content?.['application/json'];
      const example = REQUEST_EXAMPLE[operation.operationId];
      if (body && example) body.example = structuredClone(example);
      if (operation['x-tipme-idempotency-key'] === 'required')
        operation.parameters = [
          ...(operation.parameters ?? []),
          structuredClone(IDEMPOTENCY_KEY),
        ];
    }
  }
  return out;
}

/** A reference page's file name: `get /v1/pages/{handle}` → `get-pages-handle`. */
export function referenceSlug(method, route) {
  const words = route
    .replace(/^\/v1(?=\/)/, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  return [method, ...words].join('-').toLowerCase();
}
