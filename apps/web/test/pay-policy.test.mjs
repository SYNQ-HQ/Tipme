import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createPayScriptReader,
  payPageHeaders,
  payScriptOrigin,
} from '../src/lib/pay/pay-policy.ts';
import { isPayPath } from '../src/lib/pay/pay-path.ts';
import { isQuietPath } from '../src/lib/quiet-path.ts';
import {
  contentSecurityPolicy,
  routeHeaders,
} from '../src/lib/security-headers.ts';

// TipMe's own payment page (spec 2026-12-22-own-checkout-design, "Safety"): the only page the
// payment partner's script and frames may run on, and the calls it may make.

const API = 'https://api.tipme.example';
const ID = '0b0f7a52-6b0a-4a7e-9d33-0a6f2b1c9d11';
const directives = (csp) =>
  new Map(
    csp.split(';').map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name, values];
    }),
  );
const headers = (extra = {}) =>
  new Map(
    payPageHeaders({
      path: `/pay/${ID}`,
      host: 'tipme.example',
      apiOrigin: API,
      script: 'https://checkout.partner.example',
      dev: false,
      ...extra,
    }).map(({ key, value }) => [key, value]),
  );
const policy = (extra) =>
  directives(headers(extra).get('Content-Security-Policy'));

test('only /pay/<one part> is the payment page', () => {
  for (const path of [`/pay/${ID}`, `/pay/${ID}/`, '/pay/anything'])
    assert.equal(isPayPath(path), true, path);
  for (const path of [
    '/pay',
    '/pay/',
    `/pay/${ID}/more`,
    `/Pay/${ID}`,
    '/@pay',
    `/tip/${ID}`,
    '/',
  ])
    assert.equal(isPayPath(path), false, path);
});

test('the partner may run a script and frames here, and nothing else', () => {
  const csp = policy();
  assert.deepEqual(csp.get('script-src'), [
    "'self'",
    "'unsafe-inline'",
    'https://checkout.partner.example',
  ]);
  assert.deepEqual(csp.get('frame-src'), ['https://checkout.partner.example']);
  for (const [name, values] of csp)
    if (name !== 'script-src' && name !== 'frame-src')
      assert.ok(!values.includes('https://checkout.partner.example'), name);
  assert.deepEqual(csp.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(csp.get('object-src'), ["'none'"]);
});

test('its calls: this tip’s payment and status, and how the creator’s page looks', () => {
  assert.deepEqual(policy().get('connect-src'), [
    `${API}/v1/tips/${ID}/payment`,
    `${API}/v1/tips/${ID}/status`,
    'tipme.example/api/receipt-look/',
  ]);
  // Nothing that isn't an id or a plain host reaches the header.
  assert.deepEqual(policy({ path: '/pay/a;b' }).get('connect-src'), [
    'tipme.example/api/receipt-look/',
  ]);
  for (const host of [null, 'bad host', 'a;script-src *', "'self'"])
    assert.deepEqual(policy({ host }).get('connect-src'), [
      `${API}/v1/tips/${ID}/payment`,
      `${API}/v1/tips/${ID}/status`,
    ]);
  assert.deepEqual(policy({ path: '/pay/x', host: null }).get('connect-src'), [
    "'none'",
  ]);
});

test('a gift’s payment page is one too, with only that gift’s calls and its organisation’s look', () => {
  const path = `/give/pay/${ID}`;
  for (const own of [path, `${path}/`]) assert.equal(isPayPath(own), true, own);
  for (const other of [
    '/give/pay',
    '/give/pay/',
    `${path}/more`,
    `/give/grace/${ID}`,
    `/give/Pay/${ID}`,
    `/gift/${ID}`,
  ])
    assert.equal(isPayPath(other), false, other);
  const csp = policy({ path });
  assert.deepEqual(csp.get('connect-src'), [
    `${API}/v1/gifts/${ID}/payment`,
    `${API}/v1/gifts/${ID}/receipt`,
    'tipme.example/api/gift-look/',
  ]);
  assert.deepEqual(policy({ path: '/give/pay/a;b' }).get('connect-src'), [
    'tipme.example/api/gift-look/',
  ]);
  // The same script and frames, and the same privacy, as a tip's.
  assert.deepEqual(csp.get('script-src'), policy().get('script-src'));
  assert.deepEqual(csp.get('frame-src'), policy().get('frame-src'));
  const all = headers({ path });
  for (const key of ['Referrer-Policy', 'X-Robots-Tag', 'Cache-Control'])
    assert.equal(all.get(key), headers().get(key), key);
  assert.equal(isQuietPath(path), true);
  assert.equal(isQuietPath('/give/grace'), false);
});

test('not indexed, no referrer, never kept', () => {
  const all = headers();
  assert.equal(all.get('Referrer-Policy'), 'no-referrer');
  assert.equal(all.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
  assert.equal(all.get('Cache-Control'), 'private, no-store, max-age=0');
});

test('with the partner unknown, no address is allowed: the page then uses the partner’s own page', () => {
  const csp = policy({ script: null });
  assert.deepEqual(csp.get('script-src'), ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(csp.get('frame-src'), ["'none'"]);
});

test('the script’s address follows the payment provider; the pretend one only where payments are pretend', () => {
  const of = (paymentProvider) => payScriptOrigin({ paymentProvider }, API);
  assert.equal(of('bachs-live'), 'https://checkout.bachs.io');
  assert.equal(of('bachs-sandbox'), 'https://sandbox-checkout.bachs.io');
  // The pretend partner's script is served by the API.
  assert.equal(of('mock'), API);
  for (const release of [null, undefined, {}, { paymentProvider: 'other' }])
    assert.equal(payScriptOrigin(release, API), null);
});

test('the reader asks at most once a minute, keeps the last answer over a failure, and shares a read', async () => {
  let now = 0;
  let asked = 0;
  let answer = async () => ({ paymentProvider: 'bachs-live' });
  const read = createPayScriptReader({
    read: () => {
      asked += 1;
      return answer();
    },
    apiOrigin: API,
    now: () => now,
  });
  const live = 'https://checkout.bachs.io';
  assert.deepEqual(await Promise.all([read(), read()]), [live, live]);
  assert.equal(asked, 1);
  now = 59_000;
  await read();
  assert.equal(asked, 1);
  now = 61_000;
  answer = async () => {
    throw new Error('down');
  };
  assert.equal(await read(), live);
  assert.equal(asked, 2);
  now = 67_000;
  answer = async () => ({ paymentProvider: 'bachs-sandbox' });
  assert.equal(await read(), 'https://sandbox-checkout.bachs.io');
});

test('every other page’s policy names no partner, and next.config has no entry for this page', () => {
  const entries = routeHeaders({ apiOrigin: API, dev: false });
  assert.ok(entries.every(({ source }) => !source.startsWith('/pay')));
  assert.doesNotMatch(JSON.stringify(entries), /bachs/i);
  assert.equal(
    contentSecurityPolicy({ apiOrigin: API, dev: false, frames: false }),
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://api.tipme.example; font-src 'self' data:; connect-src 'self' https://api.tipme.example; media-src 'self'; manifest-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  );
});

test('the payment page and the tip button’s frame send nothing of their own; every other page does', () => {
  for (const path of [`/pay/${ID}`, '/embed/ada'])
    assert.equal(isQuietPath(path), true, path);
  for (const path of ['/', '/pay', `/tip/${ID}`, `/checkout/${ID}`, '/@ada'])
    assert.equal(isQuietPath(path), false, path);
});
