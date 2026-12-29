import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApp } from './helpers.mjs';

const WEB = 'https://www.usetipme.xyz';

/** A browser's preflight for a cross-origin GET from `from`. */
const preflight = (origin, path, from) =>
  fetch(`${origin}${path}`, {
    method: 'OPTIONS',
    headers: { origin: from, 'access-control-request-method': 'GET' },
  });

test('the public plan fees are readable by the web app, without credentials', async (t) => {
  const { origin } = await startApp(t, { WEB_ORIGIN: WEB });
  // Settings → Plan and the ops Pages tab read these in the browser (UI-01): without this header
  // the browser drops the answer and the page could only guess the fees.
  const response = await preflight(origin, '/v1/plan-fees', WEB);
  assert.equal(response.headers.get('access-control-allow-origin'), WEB);
  assert.equal(response.headers.get('access-control-allow-credentials'), null);
});

test('no other site may read the plan fees', async (t) => {
  const { origin } = await startApp(t, { WEB_ORIGIN: WEB });
  const response = await preflight(
    origin,
    '/v1/plan-fees',
    'https://evil.example',
  );
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('the staff plan-fee route stays credentialed', async (t) => {
  const { origin } = await startApp(t, { WEB_ORIGIN: WEB });
  const response = await preflight(origin, '/v1/ops/plan-fees', WEB);
  assert.equal(response.headers.get('access-control-allow-origin'), WEB);
  assert.equal(
    response.headers.get('access-control-allow-credentials'),
    'true',
  );
});

test('invites carry the session and the browser’s own secret, from the web app only', async (t) => {
  const { origin } = await startApp(t, { WEB_ORIGIN: WEB });
  for (const path of ['/v1/tip-invites', '/v1/tip-invites/open']) {
    const response = await preflight(origin, path, WEB);
    assert.equal(response.headers.get('access-control-allow-origin'), WEB);
    assert.equal(
      response.headers.get('access-control-allow-credentials'),
      'true',
    );
    const other = await preflight(origin, path, 'https://evil.example');
    assert.equal(other.headers.get('access-control-allow-origin'), null);
  }
  // A tip's own start stays without credentials.
  const tip = await preflight(origin, '/v1/tip-intents', WEB);
  assert.equal(tip.headers.get('access-control-allow-credentials'), null);
});

test('the consent page’s check and decide carry the session cookie, from the web app only', async (t) => {
  const { origin } = await startApp(t, { WEB_ORIGIN: WEB });
  // Connect with TipMe (public API step 8): the page reads who is signed in, and decides with the
  // session; without credentials the browser would never send the cookie.
  for (const path of [
    '/v1/oauth/authorize/check?client_id=app_x',
    '/v1/oauth/authorize/decide',
  ]) {
    const response = await preflight(origin, path, WEB);
    assert.equal(response.headers.get('access-control-allow-origin'), WEB);
    assert.equal(
      response.headers.get('access-control-allow-credentials'),
      'true',
    );
    const evil = await preflight(origin, path, 'https://evil.example');
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
  }
});
