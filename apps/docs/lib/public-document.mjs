// The public OpenAPI file (docs/api/public-openapi.json) is generated from the API for machines; the
// reference shows it to people. This adds what the generator leaves out, without changing any route,
// field or rule: the public host, a plain title and description per route (the API file's own words
// win when it has them), and only the /v1 routes (the health checks are for monitoring, not callers).

export const PUBLIC_HOST = 'https://open.usetipme.xyz';

/** Plain words per operation id; a route missing here still shows, titled by its method and path. */
export const OPERATION_TEXT = {
  'Me.me': {
    summary: 'Check a key and see its account',
    description:
      'Answers with the key you sent (its name, kind, scopes and last four characters), the mode (test or live), your handle and plan, and your request limits. Secret keys only. The first call in the quick start.',
  },
  'Pages.page': {
    summary: 'Read a public tip page',
    description:
      "A page's name, photo, link, currency, preset amounts, minimum amount and whether tipping is open: enough to draw your own button. Public data only. Secret or publishable keys, for your own pages.",
  },
  'Checkouts.create': {
    summary: 'Start a checkout',
    description:
      'Makes a checkout for one of your own pages and answers with its url: send the supporter there to pay on TipMe’s page. With a test key it is a test checkout that moves no money; with a live key the supporter pays for real, and the payment starts only when they press Pay. An Idempotency-Key header is required, so a retry never makes a second checkout. Unpaid checkouts expire after 60 minutes. Each key may hold a limited number of open checkouts and make a limited number an hour, by plan. Secret or publishable keys.',
  },
  'Checkouts.read': {
    summary: 'Read a checkout',
    description:
      "A checkout's current status (pending, paying, paid, failed or expired), its amount and, once paid, its tip. Check it when the supporter comes back to your return URL: the return link alone never proves a payment. Secret keys only.",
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
