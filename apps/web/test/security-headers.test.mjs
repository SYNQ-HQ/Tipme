import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STUDIO_EMBED_ORIGINS } from '@tipme/contracts';
import { createRequire } from 'node:module';
import {
  EMBED_SCRIPT_SOURCE,
  FONT_SOURCE,
  EMBED_SOURCE,
  PUBLIC_PAGE_SOURCE,
  SITE_SOURCE,
  STUDIO_PREVIEW_SOURCE,
  contentSecurityPolicy,
  routeHeaders,
  securityHeaders,
} from '../src/lib/security-headers.ts';

// The Content-Security-Policy (threat model X1). Page Studio videos (plan Task 8) open in a frame
// after the visitor taps play; only the public page may frame them. Every page frames this site and
// blob: documents (giving previews, spec §6.5).

const API = 'https://api.tipme.example';
const directives = (csp) =>
  new Map(
    csp.split(';').map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name, values];
    }),
  );

test('the CSP frames the allow-listed embed origins only on the public page', () => {
  const page = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: true }),
  );
  // Plus this site and blob: documents: Next.js keeps the first page's policy across client
  // navigations, so an in-app link from a public page must still frame a giving preview.
  assert.deepEqual(page.get('frame-src'), [
    ...STUDIO_EMBED_ORIGINS,
    "'self'",
    'blob:',
  ]);
  assert.deepEqual([...STUDIO_EMBED_ORIGINS].sort(), [
    'https://audiomack.com',
    'https://www.tiktok.com',
    'https://www.youtube-nocookie.com',
  ]);
  // Everywhere else: this site and blob: frames only (document previews, spec §6.5).
  const elsewhere = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: false }),
  );
  assert.deepEqual(elsewhere.get('frame-src'), ["'self'", 'blob:']);
  assert.deepEqual(elsewhere.get('default-src'), ["'self'"]);
});

test('framing changes nothing else in the policy', () => {
  const base = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: false }),
  );
  const page = directives(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: true }),
  );
  page.delete('frame-src');
  base.delete('frame-src');
  assert.deepEqual(page, base);
  assert.deepEqual(base.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(base.get('object-src'), ["'none'"]);
  assert.deepEqual(base.get('script-src'), ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(base.get('img-src'), ["'self'", 'data:', 'blob:', API]);
  // No video site may be reached by a script, an image or a font: frames only.
  for (const [name, values] of base)
    for (const origin of STUDIO_EMBED_ORIGINS)
      assert.ok(!values.includes(origin), `${name} lists ${origin}`);
  assert.deepEqual(
    directives(
      contentSecurityPolicy({ apiOrigin: API, dev: true, frames: false }),
    ).get('script-src'),
    ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
  );
});

test('next.config applies the framing policy to /@username only, after the site-wide one', () => {
  assert.equal(PUBLIC_PAGE_SOURCE, '/@:handle');
  const config = readFileSync(
    new URL('../next.config.ts', import.meta.url),
    'utf8',
  );
  assert.match(
    config,
    /return routeHeaders\(\{ apiOrigin: apiUrl\.origin, dev \}\);/,
  );
  const sources = routeHeaders({ apiOrigin: API, dev: false }).map(
    (r) => r.source,
  );
  // Next.js: when two entries set one header for a path, the later one wins.
  assert.ok(
    sources.indexOf(SITE_SOURCE) === 0 &&
      sources.indexOf(PUBLIC_PAGE_SOURCE) > 0,
    'the public page entry comes after the site-wide one',
  );
});

test('only the Page Studio preview may be framed, and only by this site (styles plan Task 12)', () => {
  const header = (headers, key) => headers.find((h) => h.key === key)?.value;
  const site = securityHeaders({ apiOrigin: API, dev: false, frames: false });
  assert.equal(header(site, 'X-Frame-Options'), 'DENY');
  assert.deepEqual(
    directives(header(site, 'Content-Security-Policy')).get('frame-ancestors'),
    ["'none'"],
  );
  const preview = securityHeaders({
    apiOrigin: API,
    dev: false,
    frames: false,
    framedBySelf: true,
  });
  assert.equal(header(preview, 'X-Frame-Options'), 'SAMEORIGIN');
  const csp = directives(header(preview, 'Content-Security-Policy'));
  assert.deepEqual(csp.get('frame-ancestors'), ["'self'"]);
  // Nothing else in the policy moves.
  const base = directives(header(site, 'Content-Security-Policy'));
  csp.delete('frame-ancestors');
  base.delete('frame-ancestors');
  assert.deepEqual(csp, base);
  assert.equal(STUDIO_PREVIEW_SOURCE, '/studio-preview');
  const sources = routeHeaders({ apiOrigin: API, dev: false }).map(
    (r) => r.source,
  );
  assert.ok(
    sources.indexOf(STUDIO_PREVIEW_SOURCE) > sources.indexOf(SITE_SOURCE),
    'the preview entry comes after the site-wide one',
  );
});

// Public API step 7 (plan Task 2): only /embed/… may be framed, by any site. Every other path keeps
// today's headers byte for byte: these are the values on dev (bc5563820) before step 7.
const SNAPSHOT_SITE_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://api.tipme.example; font-src 'self' data:; connect-src 'self' https://api.tipme.example; media-src 'self'; manifest-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
const SNAPSHOT_PUBLIC_CSP = SNAPSHOT_SITE_CSP.replace(
  "frame-src 'self' blob:",
  "frame-src https://www.youtube-nocookie.com https://www.tiktok.com https://audiomack.com 'self' blob:",
);
const SNAPSHOT_PREVIEW_CSP = SNAPSHOT_SITE_CSP.replace(
  "frame-ancestors 'none'",
  "frame-ancestors 'self'",
);
const snapshot = (frameOptions, csp) => [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: frameOptions },
  { key: 'Content-Security-Policy', value: csp },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
];

test('every path but /embed/… keeps today’s headers byte for byte', () => {
  const routes = new Map(
    routeHeaders({ apiOrigin: API, dev: false }).map((r) => [
      r.source,
      r.headers,
    ]),
  );
  assert.deepEqual(
    [...routes.keys()],
    [
      SITE_SOURCE,
      EMBED_SOURCE,
      EMBED_SCRIPT_SOURCE,
      FONT_SOURCE,
      PUBLIC_PAGE_SOURCE,
      STUDIO_PREVIEW_SOURCE,
    ],
  );
  // The partner's card boxes load our font inside their own frames, so a font file may be read by
  // any site; nothing else about it changes.
  assert.equal(FONT_SOURCE, '/_next/static/media/:file*');
  assert.deepEqual(routes.get(FONT_SOURCE), [
    { key: 'Access-Control-Allow-Origin', value: '*' },
  ]);
  assert.deepEqual(
    routes.get(SITE_SOURCE),
    snapshot('DENY', SNAPSHOT_SITE_CSP),
  );
  assert.deepEqual(
    routes.get(PUBLIC_PAGE_SOURCE),
    snapshot('DENY', SNAPSHOT_PUBLIC_CSP),
  );
  assert.deepEqual(
    routes.get(STUDIO_PREVIEW_SOURCE),
    snapshot('SAMEORIGIN', SNAPSHOT_PREVIEW_CSP),
  );
});

test('the embed policy is the site policy framed by anyone, with no X-Frame-Options', () => {
  const embed = routeHeaders({ apiOrigin: API, dev: false }).find(
    (r) => r.source === EMBED_SOURCE,
  ).headers;
  assert.equal(
    embed.find((h) => h.key === 'X-Frame-Options'),
    undefined,
  );
  assert.deepEqual(
    embed.find((h) => h.key === 'Content-Security-Policy').value,
    SNAPSHOT_SITE_CSP.replace("frame-ancestors 'none'", 'frame-ancestors *'),
  );
  // No Studio video origins on the embed.
  for (const origin of STUDIO_EMBED_ORIGINS)
    assert.ok(!embed.some((h) => h.value.includes(origin)));
  assert.deepEqual(
    embed.map((h) => h.key),
    [
      'X-Content-Type-Options',
      'Referrer-Policy',
      'Content-Security-Policy',
      'Permissions-Policy',
    ],
  );
});

test('the site-wide entry skips /embed/<one segment> only; bare /embed and deeper paths keep refusing frames', () => {
  // Next.js's own matcher for custom routes.
  const require = createRequire(import.meta.url);
  const {
    getPathMatch,
  } = require('next/dist/shared/lib/router/utils/path-match');
  // Next's options for header sources: case is ignored.
  const opts = { strict: true, sensitive: false, removeUnnamedParams: true };
  const site = getPathMatch(SITE_SOURCE, opts);
  const embed = getPathMatch(EMBED_SOURCE, opts);
  for (const path of [
    '/',
    '/@ada',
    '/dashboard',
    '/embedded',
    '/embed',
    '/tip/x',
    // Deeper than /embed/<handle>: Next's own 404 with the full site header, never framed.
    '/embed/ada/x',
    '/embed/ada/x/y',
  ])
    assert.ok(site(path) && !embed(path), path);
  for (const path of ['/embed/ada', '/embed/v1.js', '/embed/Ada_9'])
    assert.ok(!site(path) && embed(path), path);
  assert.ok(getPathMatch(EMBED_SCRIPT_SOURCE, opts)('/embed/v1.js'));
});

test('the embed script is cached for a year and loadable with SRI from any site', () => {
  const script = routeHeaders({ apiOrigin: API, dev: false }).find(
    (r) => r.source === EMBED_SCRIPT_SOURCE,
  ).headers;
  assert.deepEqual(script, [
    { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
    { key: 'Access-Control-Allow-Origin', value: '*' },
    { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
  ]);
});

/** The headers Next sends for `path`: every matching entry in order, a later one winning per key. */
function sentHeaders(path) {
  const require = createRequire(import.meta.url);
  const {
    getPathMatch,
  } = require('next/dist/shared/lib/router/utils/path-match');
  const sent = new Map();
  for (const route of routeHeaders({ apiOrigin: API, dev: false }))
    if (
      getPathMatch(route.source, {
        strict: true,
        sensitive: false,
        removeUnnamedParams: true,
      })(path)
    )
      for (const { key, value } of route.headers)
        sent.set(key.toLowerCase(), value);
  return sent;
}

test('the /embed page may be cached for a minute, by shared caches for five (decision 10)', () => {
  for (const path of ['/embed/ada', '/embed/Ada_9'])
    assert.equal(
      sentHeaders(path).get('cache-control'),
      'public, max-age=60, s-maxage=300',
      path,
    );
  // The script keeps its year; no other page gets a cache header from here.
  assert.equal(
    sentHeaders('/embed/v1.js').get('cache-control'),
    'public, max-age=31536000, immutable',
  );
  for (const path of ['/', '/@ada', '/dashboard', '/embed', '/embed/ada/x'])
    assert.equal(sentHeaders(path).get('cache-control'), undefined, path);
  // Known (review round 3): header sources ignore case, so these rules alone would treat
  // /Embed/ada as the embed. The proxy answers first with a 308 to /embed/ada that refuses frames
  // (embed-case-redirect.test.mjs, embed-page.spec.ts).
  assert.equal(sentHeaders('/Embed/ada').get('x-frame-options'), undefined);
});

test('the consent page (/oauth/authorize) is never framed: the site-wide refusal covers it', () => {
  const source = new RegExp(`^${SITE_SOURCE}$`);
  assert.match('/oauth/authorize', source);
  const headers = new Map(
    securityHeaders({ apiOrigin: API, dev: false, frames: false }).map((h) => [
      h.key,
      h.value,
    ]),
  );
  assert.equal(headers.get('X-Frame-Options'), 'DENY');
  assert.deepEqual(
    directives(headers.get('Content-Security-Policy')).get('frame-ancestors'),
    ["'none'"],
  );
  // No narrower entry overrides it for this path.
  for (const route of routeHeaders({ apiOrigin: API, dev: false }))
    if (route.source !== SITE_SOURCE)
      assert.doesNotMatch(route.source, /oauth/, route.source);
});

// Cloudflare Turnstile on sign-in codes (owner, 22 Dec 2026): the proxy sends this policy on the pages
// that ask for a code, while the switch is on.
test('the bot check opens Cloudflare’s script and frame, and nothing else in the policy', () => {
  const base = { apiOrigin: API, dev: false, frames: false };
  const off = directives(contentSecurityPolicy(base));
  const on = directives(contentSecurityPolicy({ ...base, botCheck: true }));
  const cloudflare = 'https://challenges.cloudflare.com';
  assert.deepEqual(on.get('script-src'), [
    ...off.get('script-src'),
    cloudflare,
  ]);
  assert.deepEqual(on.get('frame-src'), [...off.get('frame-src'), cloudflare]);
  for (const name of ['script-src', 'frame-src']) {
    on.delete(name);
    off.delete(name);
  }
  assert.deepEqual(on, off);
  // No route's fixed policy has it: only the proxy adds it.
  for (const route of routeHeaders({ apiOrigin: API, dev: false }))
    assert.ok(!JSON.stringify(route.headers).includes('cloudflare'));
});
