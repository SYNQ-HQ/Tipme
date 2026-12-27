import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { get as httpGet } from 'node:http';
import { after, before, test } from 'node:test';
import { ensureReferralCode } from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  deviceHashOf,
  referralKeys,
  readReferralCookie,
  signReferralCookie,
} from '../../apps/api/dist/referrals/referral-tokens.js';
import { REDIS } from '../../apps/api/dist/infra/infra.module.js';
import {
  AUTH_CODE_SECRET,
  WEB,
  browserHeaders,
  setSwitch,
  startStack,
} from './helpers.mjs';

// Referral links, Task 6: config, the link redirect, visit, pending and check. Cookie stuffing
// (Review Focus 1) and "first code wins" (Review Focus 3) are checked here.

const keys = referralKeys(AUTH_CODE_SECRET);
const cookieFor = (code, firstSeenMs = Date.now()) =>
  `tipme_ref=${signReferralCookie(keys.cookieKey, { code, firstSeenMs })}`;
const NAVIGATE = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
const SIGNALS = (n = 1) => ({
  userAgent: `agent-${n}`,
  platform: 'test',
  screen: '1x1',
  timezone: 'UTC',
  canvasHash: `canvas-${n}`,
});

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB },
  });
});
after(async () => {
  await stack.stop();
  await database.close();
});

const setSwitches = async (referrals, deviceMatch) => {
  await setSwitch(database.pool, 'referrals', referrals);
  await setSwitch(database.pool, 'referral_device_match', deviceMatch);
};

async function newCode() {
  const { rows } = await database.pool.query(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`r-${randomUUID()}@referral.example`],
  );
  return ensureReferralCode(database.db, rows[0].id);
}

// node:http, not fetch: fetch writes its own Sec-Fetch-Mode, and a test must control these headers.
const get = (path, headers = {}, api = stack.api) =>
  new Promise((resolve, reject) => {
    const request = httpGet(`${api}${path}`, { headers }, (response) => {
      let text = '';
      response.on('data', (chunk) => (text += chunk));
      response.on('end', () =>
        resolve({
          status: response.statusCode,
          headers: {
            get: (name) => response.headers[name.toLowerCase()] ?? null,
            getSetCookie: () => response.headers['set-cookie'] ?? [],
          },
          json: async () => JSON.parse(text),
        }),
      );
    });
    request.on('error', reject);
  });
const post = (path, body, cookie, api = stack.api) =>
  fetch(`${api}${path}`, {
    method: 'POST',
    headers: browserHeaders(cookie, { 'sec-fetch-mode': 'cors' }),
    body: JSON.stringify(body),
  });
const refCookie = (response) =>
  response.headers.getSetCookie().find((c) => c.startsWith('tipme_ref='));
const codeInCookie = (setCookie) =>
  readReferralCookie(
    keys.cookieKey,
    setCookie.split(';')[0].slice('tipme_ref='.length),
    Date.now(),
  );
const marksFor = async (codeId) =>
  Number(
    (
      await database.pool.query(
        'SELECT count(*) FROM referral_device_marks WHERE code_id = $1',
        [codeId],
      )
    ).rows[0].count,
  );

test('config reports deviceMatch from the switch', async () => {
  await setSwitches(true, false);
  let response = await get('/v1/referrals/config');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { deviceMatch: false } });
  await setSwitches(true, true);
  response = await get('/v1/referrals/config');
  assert.deepEqual(await response.json(), { data: { deviceMatch: true } });
});

// Approved 27 Dec 2026 (board batch 16): the link asks first, so the page must know what is saved.
test('config says a link is saved, and until when, only for a valid cookie', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  const seen = Date.now() - 3 * 86_400_000;
  const saved = async (cookie) =>
    (await (await get('/v1/referrals/config', cookie ? { cookie } : {})).json())
      .data.savedUntil;
  assert.equal(
    await saved(cookieFor(link.code, seen)),
    new Date(seen + 30 * 86_400_000).toISOString(),
  );
  assert.equal(await saved(null), undefined);
  assert.equal(await saved('tipme_ref=made.up'), undefined);
  assert.equal(
    await saved(cookieFor(link.code, Date.now() - 31 * 86_400_000)),
    undefined,
  );
});

test('forget clears the cookie and this device’s marks, and nobody else’s', async () => {
  await setSwitches(true, true);
  const link = await newCode();
  await post('/v1/referrals/visit', { code: link.code, signals: SIGNALS(71) });
  await post('/v1/referrals/visit', { code: link.code, signals: SIGNALS(72) });
  assert.equal(await marksFor(link.id), 2);
  const response = await post(
    '/v1/referrals/forget',
    { signals: SIGNALS(71) },
    cookieFor(link.code),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { ok: true } });
  assert.match(refCookie(response), /^tipme_ref=;.*Expires=Thu, 01 Jan 1970/);
  assert.equal(await marksFor(link.id), 1);
  const pending = await post('/v1/referrals/pending', { signals: SIGNALS(71) });
  assert.deepEqual(await pending.json(), { data: { code: null } });
});

test('forget needs the CSRF header, and works with device matching off', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  const bare = await fetch(`${stack.api}/v1/referrals/forget`, {
    method: 'POST',
    headers: { origin: WEB, 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(bare.status, 403);
  const response = await post('/v1/referrals/forget', {}, cookieFor(link.code));
  assert.equal(response.status, 200);
  assert.match(refCookie(response), /^tipme_ref=;/);
});

test('the link with navigate/document headers sets a signed 30-day cookie and redirects', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  const response = await get(
    `/v1/referrals/r/${link.code.toLowerCase()}?next=/sign-up`,
    NAVIGATE,
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), `${WEB}/sign-up`);
  const setCookie = refCookie(response);
  assert.ok(setCookie, 'cookie set');
  assert.equal(codeInCookie(setCookie).code, link.code);
  assert.match(setCookie, /; HttpOnly/);
  assert.match(setCookie, /; SameSite=Lax/);
  assert.match(setCookie, /; Path=\//);
  assert.match(setCookie, /; Max-Age=2592000/);
  // WEB is plain-http localhost, where the existing auth cookies are not Secure either.
  assert.doesNotMatch(setCookie, /Secure/i);
});

test('the link with no Sec-Fetch headers (an old browser) sets the cookie', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  const response = await get(`/v1/referrals/r/${link.code}`);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), `${WEB}/`);
  assert.ok(refCookie(response));
});

test('cookie stuffing: an image or fetch load of the link redirects but sets no cookie', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  for (const headers of [
    { 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image' },
    { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'image' },
    { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' },
    { 'sec-fetch-mode': 'navigate' },
  ]) {
    const response = await get(`/v1/referrals/r/${link.code}`, headers);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), `${WEB}/`);
    assert.equal(refCookie(response), undefined, JSON.stringify(headers));
  }
});

test('an unsafe next redirects to the web root', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  for (const next of ['//evil.example', 'https://evil.example', '/\\evil']) {
    const response = await get(
      `/v1/referrals/r/${link.code}?next=${encodeURIComponent(next)}`,
      NAVIGATE,
    );
    assert.equal(response.headers.get('location'), `${WEB}/`);
  }
});

test('an unknown code redirects and sets no cookie', async () => {
  await setSwitches(true, false);
  const response = await get('/v1/referrals/r/NOSUCHCODE', NAVIGATE);
  assert.equal(response.status, 302);
  assert.equal(refCookie(response), undefined);
});

test('a link with a valid cookie already present never replaces it', async () => {
  await setSwitches(true, false);
  const first = await newCode();
  const second = await newCode();
  const response = await get(`/v1/referrals/r/${second.code}`, {
    ...NAVIGATE,
    cookie: cookieFor(first.code),
  });
  assert.equal(response.status, 302);
  assert.equal(refCookie(response), undefined);
});

test('visit with the CSRF header sets the cookie; without it, it is refused', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  const response = await post('/v1/referrals/visit', { code: link.code });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { ok: true } });
  const setCookie = refCookie(response);
  assert.ok(setCookie);
  assert.equal(codeInCookie(setCookie).code, link.code);
  assert.match(setCookie, /; HttpOnly/);
  assert.match(setCookie, /; Max-Age=2592000/);

  const refused = await fetch(`${stack.api}/v1/referrals/visit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: WEB },
    body: JSON.stringify({ code: link.code }),
  });
  assert.equal(refused.status, 403);
  assert.equal(refCookie(refused), undefined);
});

test('a second visit with another code keeps the first cookie and its time', async () => {
  await setSwitches(true, true);
  const first = await newCode();
  const second = await newCode();
  const earlier = Date.now() - 5 * 86_400_000;
  const response = await post(
    '/v1/referrals/visit',
    { code: second.code, signals: SIGNALS(7) },
    cookieFor(first.code, earlier),
  );
  assert.equal(response.status, 200);
  assert.equal(refCookie(response), undefined);
});

test('after 30 days a new link replaces the old cookie', async () => {
  await setSwitches(true, false);
  const first = await newCode();
  const second = await newCode();
  const response = await post(
    '/v1/referrals/visit',
    { code: second.code },
    cookieFor(first.code, Date.now() - 31 * 86_400_000),
  );
  assert.equal(codeInCookie(refCookie(response)).code, second.code);
});

test('visit with an unknown or switched-off code answers ok and records nothing', async () => {
  await setSwitches(true, true);
  const off = await newCode();
  await database.pool.query(
    'UPDATE referral_codes SET switched_off_at = now() WHERE id = $1',
    [off.id],
  );
  for (const code of ['NOSUCHCODE', off.code]) {
    const response = await post('/v1/referrals/visit', {
      code,
      signals: SIGNALS(8),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: { ok: true } });
    assert.equal(refCookie(response), undefined);
  }
  assert.equal(await marksFor(off.id), 0);
});

test('visit records a device mark only with the device switch on and signals sent', async () => {
  const link = await newCode();
  await setSwitches(true, false);
  await post('/v1/referrals/visit', { code: link.code, signals: SIGNALS(2) });
  assert.equal(await marksFor(link.id), 0, 'device switch off');
  await setSwitches(true, true);
  await post('/v1/referrals/visit', { code: link.code });
  assert.equal(await marksFor(link.id), 0, 'no signals');
  await post('/v1/referrals/visit', { code: link.code, signals: SIGNALS(2) });
  assert.equal(await marksFor(link.id), 1);
});

test('pending returns the cookie code, or null', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  let response = await post('/v1/referrals/pending', {}, cookieFor(link.code));
  assert.deepEqual(await response.json(), { data: { code: link.code } });
  response = await post('/v1/referrals/pending', {});
  assert.deepEqual(await response.json(), { data: { code: null } });
  response = await post('/v1/referrals/pending', {}, 'tipme_ref=junk.AAAA');
  assert.deepEqual(await response.json(), { data: { code: null } });
});

test('pending finds the code by device mark when device matching is on', async () => {
  await setSwitches(true, true);
  const link = await newCode();
  await post('/v1/referrals/visit', { code: link.code, signals: SIGNALS(3) });
  const response = await post('/v1/referrals/pending', {
    signals: SIGNALS(3),
  });
  assert.deepEqual(await response.json(), { data: { code: link.code } });
});

test('check is true for a live code and false for a switched-off or unknown one', async () => {
  await setSwitches(true, false);
  const live = await newCode();
  const off = await newCode();
  await database.pool.query(
    'UPDATE referral_codes SET switched_off_at = now() WHERE id = $1',
    [off.id],
  );
  for (const [code, valid] of [
    [live.code, true],
    [live.code.toLowerCase(), true],
    [off.code, false],
    ['NOSUCHCODE', false],
  ]) {
    const response = await post('/v1/referrals/check', { code });
    assert.deepEqual(await response.json(), { data: { valid } }, code);
  }
});

test('with the referrals switch off every route is 404 except the redirect, which sets no cookie', async () => {
  await setSwitches(false, false);
  const link = await newCode();
  assert.equal((await get('/v1/referrals/config')).status, 404);
  for (const [path, body] of [
    ['/v1/referrals/visit', { code: link.code }],
    ['/v1/referrals/pending', {}],
    ['/v1/referrals/check', { code: link.code }],
  ])
    assert.equal((await post(path, body)).status, 404, path);
  const response = await get(
    `/v1/referrals/r/${link.code}?next=/pricing`,
    NAVIGATE,
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), `${WEB}/pricing`);
  assert.equal(refCookie(response), undefined);
});

test('the 501st device mark from one address in a day is not recorded', async () => {
  // 500 a day (owner, 9 Dec): a BRM's drive on one carrier address needs far more than 20.
  const limited = await readyStack();
  try {
    await setSwitches(true, true);
    const link = await newCode();
    let sent = 0;
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        while (sent < 501) {
          const n = ++sent;
          const response = await post(
            '/v1/referrals/visit',
            { code: link.code, signals: SIGNALS(1000 + n) },
            undefined,
            limited.api,
          );
          assert.equal(response.status, 200, `visit ${n}`);
          assert.deepEqual(await response.json(), { data: { ok: true } });
        }
      }),
    );
    assert.equal(await marksFor(link.id), 500);
  } finally {
    await limited.stop();
  }
});

test('the cookie is Secure when the web app is on https', async () => {
  const secure = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: 'https://tipme.example' },
  });
  try {
    await setSwitches(true, false);
    const link = await newCode();
    const response = await get(
      `/v1/referrals/r/${link.code}`,
      NAVIGATE,
      secure.api,
    );
    assert.equal(response.headers.get('location'), 'https://tipme.example/');
    assert.match(refCookie(response), /; Secure/);
  } finally {
    await secure.stop();
  }
});

// ---- Fix round 1

/** A stack that has finished connecting to Redis, so the limiter really counts. */
async function readyStack(apiEnv = {}) {
  const started = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, ...apiEnv },
  });
  const deadline = Date.now() + 10_000;
  while ((await fetch(`${started.api}/health/ready`)).status !== 200) {
    if (Date.now() > deadline) throw new Error('API never became ready');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  // A fixed one-minute window must not roll over mid-test.
  const into = Date.now() % 60_000;
  if (into > 50_000)
    await new Promise((resolve) => setTimeout(resolve, 60_500 - into));
  return started;
}

test('a second link with a first-code cookie and no mark marks the first code, never the second', async () => {
  await setSwitches(true, true);
  const first = await newCode();
  const second = await newCode();
  const oneDay = Date.now() - 86_400_000;
  const response = await post(
    '/v1/referrals/visit',
    { code: second.code, signals: SIGNALS(41) },
    cookieFor(first.code, oneDay),
  );
  assert.equal(response.status, 200);
  assert.equal(refCookie(response), undefined);
  assert.equal(await marksFor(second.id), 0);
  assert.equal(await marksFor(first.id), 1);
  const pending = await post('/v1/referrals/pending', {
    signals: SIGNALS(41),
  });
  assert.deepEqual(await pending.json(), { data: { code: first.code } });
});

test('a cookie for a code that is no longer live gets no mark for either code', async () => {
  await setSwitches(true, true);
  const first = await newCode();
  const second = await newCode();
  await database.pool.query(
    'UPDATE referral_codes SET switched_off_at = now() WHERE id = $1',
    [first.id],
  );
  await post(
    '/v1/referrals/visit',
    { code: second.code, signals: SIGNALS(42) },
    cookieFor(first.code),
  );
  assert.equal(await marksFor(first.id), 0);
  assert.equal(await marksFor(second.id), 0);
});

test('with the switch off the routes stay 404 however many requests come', async () => {
  const off = await readyStack();
  try {
    await setSwitches(false, false);
    for (let n = 0; n < 130; n++) {
      const response = await get('/v1/referrals/config', {}, off.api);
      assert.equal(response.status, 404, `request ${n + 1}`);
    }
    for (const path of ['visit', 'pending', 'check']) {
      const response = await post(
        `/v1/referrals/${path}`,
        { code: 'ABCD234' },
        undefined,
        off.api,
      );
      assert.equal(response.status, 404, path);
    }
  } finally {
    await off.stop();
  }
});

test('past its limit the link still redirects, without a cookie, and never answers 429', async () => {
  const limited = await readyStack();
  try {
    await setSwitches(true, false);
    const link = await newCode();
    const window = Math.floor(Date.now() / 60_000);
    // The link and visit share one allowance of 600 a minute per address; 20 at a time, so the
    // 600 land well inside the window readyStack leaves.
    let sent = 0;
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        while (sent < 600) {
          const n = ++sent;
          const response = await get(
            `/v1/referrals/r/NOSUCHCODE?next=/pricing`,
            NAVIGATE,
            limited.api,
          );
          assert.equal(response.status, 302, `request ${n}`);
        }
      }),
    );
    const response = await get(
      `/v1/referrals/r/${link.code}?next=/pricing`,
      NAVIGATE,
      limited.api,
    );
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), `${WEB}/pricing`);
    assert.equal(refCookie(response), undefined);
    // A visit, which shares the allowance, answers 429 past it.
    const refused = await post(
      '/v1/referrals/visit',
      { code: link.code },
      undefined,
      limited.api,
    );
    assert.equal(refused.status, 429);
    assert.equal(
      Math.floor(Date.now() / 60_000),
      window,
      'the burst finished inside one window',
    );
  } finally {
    await limited.stop();
  }
});

test('when the mark counter cannot be read no mark is recorded, but visit still answers ok and sets the cookie', async () => {
  const broken = await readyStack();
  try {
    await setSwitches(true, true);
    const link = await newCode();
    const redis = broken.app.get(REDIS);
    redis.multi = () => {
      throw new Error('redis is down');
    };
    const response = await post(
      '/v1/referrals/visit',
      { code: link.code, signals: SIGNALS(51) },
      undefined,
      broken.api,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: { ok: true } });
    assert.ok(refCookie(response), 'cookie still set');
    assert.equal(await marksFor(link.id), 0);
  } finally {
    await broken.stop();
  }
});

test('weak signals record no mark, and pending finds nothing for them', async () => {
  await setSwitches(true, true);
  const link = await newCode();
  const weakSets = [
    {},
    { userAgent: 'x' },
    { userAgent: 'x', screen: '1x1', timezone: 'UTC' },
    { platform: 'p', canvasHash: 'c' },
  ];
  for (const signals of weakSets) {
    const response = await post('/v1/referrals/visit', {
      code: link.code,
      signals,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: { ok: true } });
  }
  assert.equal(await marksFor(link.id), 0);
  // Even a mark that exists for a weak set (written before this rule) is never looked up.
  for (const signals of weakSets) {
    await database.pool.query(
      `INSERT INTO referral_device_marks (id, device_hash, code_id, first_seen_at, expires_at)
       VALUES (gen_random_uuid(), $1, $2, now(), now() + interval '30 days')`,
      [deviceHashOf(keys.deviceKey, signals), link.id],
    );
    const response = await post('/v1/referrals/pending', { signals });
    assert.deepEqual(await response.json(), { data: { code: null } });
  }
});

test('the web app can call the referral routes with its cookie (CORS: credentialed, its own origin only)', async () => {
  await setSwitches(true, false);
  const preflight = (origin, method, path) =>
    fetch(`${stack.api}${path}`, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': method,
        'access-control-request-headers': 'content-type,x-tipme-csrf',
      },
    });
  for (const [method, path] of [
    ['POST', '/v1/referrals/visit'],
    ['POST', '/v1/referrals/pending'],
    ['POST', '/v1/referrals/check'],
    ['GET', '/v1/referrals/config'],
  ]) {
    const ok = await preflight(WEB, method, path);
    assert.equal(ok.headers.get('access-control-allow-origin'), WEB, path);
    assert.equal(
      ok.headers.get('access-control-allow-credentials'),
      'true',
      path,
    );
    assert.match(
      ok.headers.get('access-control-allow-headers') ?? '',
      /x-tipme-csrf/,
      path,
    );
    const evil = await preflight('https://evil.example', method, path);
    assert.equal(evil.headers.get('access-control-allow-origin'), null, path);
  }
  const answer = await fetch(`${stack.api}/v1/referrals/config`, {
    headers: { origin: WEB },
  });
  assert.equal(answer.headers.get('access-control-allow-origin'), WEB);
  assert.equal(answer.headers.get('access-control-allow-credentials'), 'true');
});

// ---- Final review fixes

test('pending and check refuse a call without the CSRF header (Origin alone is not enough)', async () => {
  await setSwitches(true, false);
  for (const [path, body] of [
    ['/v1/referrals/pending', {}],
    ['/v1/referrals/check', { code: 'ABCD234' }],
  ]) {
    const refused = await fetch(`${stack.api}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify(body),
    });
    assert.equal(refused.status, 403, path);
    assert.equal((await refused.json()).error.code, 'FORBIDDEN_ORIGIN', path);
  }
});

test('a prefetch or prerender of the link redirects but plants no cookie', async () => {
  await setSwitches(true, false);
  const link = await newCode();
  for (const purpose of ['prefetch', 'prefetch;prerender', 'prerender']) {
    const response = await get(`/v1/referrals/r/${link.code}?next=/pro`, {
      ...NAVIGATE,
      'sec-purpose': purpose,
    });
    assert.equal(response.status, 302, purpose);
    assert.equal(response.headers.get('location'), `${WEB}/pro`, purpose);
    assert.equal(refCookie(response), undefined, purpose);
  }
  // The same request without Sec-Purpose is a real visit.
  const real = await get(`/v1/referrals/r/${link.code}`, NAVIGATE);
  assert.ok(refCookie(real));
});

test('the mark for a cookie code expires 30 days after the cookie was first seen', async () => {
  await setSwitches(true, true);
  const link = await newCode();
  const firstSeen = Date.now() - 29 * 86_400_000;
  await post(
    '/v1/referrals/visit',
    { code: link.code, signals: SIGNALS(61) },
    cookieFor(link.code, firstSeen),
  );
  const [mark] = (
    await database.pool.query(
      'SELECT first_seen_at, expires_at FROM referral_device_marks WHERE code_id = $1',
      [link.id],
    )
  ).rows;
  assert.ok(mark, 'a mark is written');
  assert.equal(mark.first_seen_at.getTime(), firstSeen);
  assert.equal(mark.expires_at.getTime(), firstSeen + 30 * 86_400_000);
});
