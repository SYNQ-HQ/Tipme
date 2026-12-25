import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiCheckout,
  createTestCheckout,
  DEMO_PROFILES,
  findAppForOps,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  AUTH_CODE_SECRET,
  Redis,
  REDIS_URL,
  browserHeaders,
  setSwitch,
  truncateOAuthApps,
  signIn,
  startStack,
  WEB,
} from './helpers.mjs';

// Public API step 8, Tasks 6, 7 and 9 on the app API: the consent screen's check and decide (board
// A6, decisions 3, 7 and 8), Developers → Apps (A1–A4) and Settings → Connected apps (A5). Made-up
// apps only; nothing is sent anywhere.

const [ADA, TOBI] = DEMO_PROFILES;
const REDIRECT = 'https://books.example.com/oauth/tipme';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

let database;
let stack;
let ada;
let tobi;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
    workerEnv: { WEBHOOK_DELIVERY_INTERVAL_MS: '0' },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
});
after(async () => {
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  await setSwitch(database.pool, 'oauth_apps', true);
  await truncateOAuthApps(database.pool);
  await database.pool.query('DELETE FROM developer_limits');
  // I-3 (owner, 21 Dec 2026, option 1): Tobi, who owns the apps here, is on You collect, so his
  // apps can charge a fee; the I-3 test moves him off it for itself.
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`,
    [TOBI.id],
  );
});

const call = (method, path, { cookie = ada.cookie, body, headers } = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers:
      headers ??
      (cookie === null
        ? {}
        : method === 'GET'
          ? { cookie }
          : browserHeaders(cookie)),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function refused(response, status, code) {
  assert.equal(response.status, status, code);
  const { error } = await response.json();
  assert.equal(error.code, code);
  return error;
}

const appBody = (extra = {}) => ({
  name: 'Example Books',
  logoUploadId: null,
  kind: 'server',
  website: 'https://books.example.com',
  privacyUrl: 'https://books.example.com/privacy',
  redirectUris: [REDIRECT, 'http://localhost:4000/cb'],
  returnUrls: ['https://books.example.com/thanks'],
  scopes: ['pages:read', 'tips:read', 'checkouts:write', 'balance:read'],
  webhookUrlTest: null,
  webhookUrlLive: null,
  description: 'Sells books and takes tips.',
  ...extra,
});

/**
 * A live key code for this person (fix round 1, I-1): asked for through the route, then its stored
 * hash replaced so the test knows it.
 */
async function liveCode(person, profile, code = '123456') {
  const email = `${profile.handle}@example.com`;
  await database.pool.query(
    `UPDATE users SET email = $2, email_verified_at = now(), email_changed_at = NULL
      WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [profile.id, email],
  );
  await database.pool.query(`DELETE FROM email_codes`);
  const sent = await call('POST', '/v1/me/developer/keys/code', {
    cookie: person.cookie,
  });
  assert.equal(sent.status, 202);
  await database.pool.query(
    `UPDATE email_codes SET code_hmac = $1 WHERE purpose = 'developer_live_key'`,
    [
      createHmac('sha256', AUTH_CODE_SECRET)
        .update(`email:${email}:developer_live_key:${code}`)
        .digest('hex'),
    ],
  );
  return code;
}

/** Tobi's app (reviewed unless told otherwise), made through the dashboard route. */
async function tobiApp({ reviewed = true, ...extra } = {}) {
  const body = appBody(extra);
  const response = await call('POST', '/v1/me/developer/apps', {
    cookie: tobi.cookie,
    body: {
      ...body,
      ...(body.kind === 'server'
        ? { emailCode: await liveCode(tobi, TOBI) }
        : {}),
    },
  });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  if (reviewed)
    await database.pool.query(
      `UPDATE oauth_apps SET review_state = 'reviewed', reviewed_at = now() WHERE client_id = $1`,
      [data.app.clientId],
    );
  return data;
}

const challenge = createHash('sha256')
  .update(randomBytes(32).toString('base64url'))
  .digest('base64url');

const authorizeQuery = (clientId, extra = {}) =>
  new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope: 'pages:read tips:read',
    state: 'xyz-123',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...extra,
  });

const check = async (query, cookie = ada.cookie) => {
  const response = await call(
    'GET',
    `/v1/oauth/authorize/check?${query.toString()}`,
    { cookie },
  );
  assert.equal(response.status, 200);
  return (await response.json()).data;
};

const decide = (query, decision, cookie = ada.cookie, extra = {}) =>
  call('POST', '/v1/oauth/authorize/decide', {
    cookie,
    body: { query: query.toString(), decision, ...extra },
  });

test('switch off: every route is an unknown path, but Connected apps still lists and revokes', async () => {
  const { app } = await tobiApp();
  assert.equal(
    (await decide(authorizeQuery(app.clientId), 'allow')).status,
    200,
  );
  await setSwitch(database.pool, 'oauth_apps', false);
  await refused(await call('GET', '/v1/me/developer/apps'), 404, 'NOT_FOUND');
  await refused(
    await call('GET', '/v1/oauth/authorize/check?client_id=x'),
    404,
    'NOT_FOUND',
  );
  // Fix round 1 (I-2): people can still see and end their connections while apps are off.
  const listed = await call('GET', '/v1/me/connected-apps');
  assert.equal(listed.status, 200);
  const [connection] = (await listed.json()).data;
  assert.equal(connection.appName, 'Example Books');
  const revoked = await call(
    'POST',
    `/v1/me/connected-apps/${connection.grant}/revoke`,
  );
  assert.equal(revoked.status, 200);
  // Someone with nothing to revoke sees no new section while apps are off: 404, as before.
  await refused(
    await call('GET', '/v1/me/connected-apps', { cookie: tobi.cookie }),
    404,
    'NOT_FOUND',
  );
});

test('M-6: the consent screen is the bad page while the mode’s API is off', async () => {
  const { app } = await tobiApp();
  await setSwitch(database.pool, 'developer_api', false);
  assert.deepEqual(await check(authorizeQuery(app.clientId)), { view: 'bad' });
  assert.equal(
    (await check(authorizeQuery(app.clientId, { mode: 'test' }))).view,
    'ask',
  );
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', false);
  assert.deepEqual(
    await check(authorizeQuery(app.clientId, { mode: 'test' })),
    { view: 'bad' },
  );
});

test('I-1: your own app on your own live account needs the emailed code and sends a notice; never straight back', async () => {
  const notices = async () =>
    Number(
      (
        await database.pool.query(
          `SELECT count(*) AS n FROM mail_messages WHERE type = 'developer_live_key_made'`,
        )
      ).rows[0].n,
    );
  const before = await notices();
  const { app } = await tobiApp({ reviewed: false });
  const query = authorizeQuery(app.clientId);
  const asked = await check(query, tobi.cookie);
  assert.equal(asked.view, 'ask');
  assert.equal(asked.own, true);
  assert.equal(asked.liveCode, true);
  await refused(await decide(query, 'allow', tobi.cookie), 400, 'CODE_INVALID');
  const code = await liveCode(tobi, TOBI, '246810');
  await refused(
    await decide(query, 'allow', tobi.cookie, { emailCode: '000000' }),
    400,
    'CODE_INVALID',
  );
  const allowed = await decide(query, 'allow', tobi.cookie, {
    emailCode: code,
  });
  assert.equal(allowed.status, 200);
  assert.match(
    new URL((await allowed.json()).data.redirect).searchParams.get('code'),
    /^[0-9A-Za-z]{43}$/,
  );
  assert.equal(
    (await notices()) - before,
    2,
    'the secret made, then the live access',
  );
  // Nothing new asked: still the screen with the code, never straight back.
  const again = await check(query, tobi.cookie);
  assert.equal(again.view, 'ask');
  assert.equal(again.liveCode, true);
  // Test mode on your own account needs no code.
  const test = await check(
    authorizeQuery(app.clientId, { mode: 'test' }),
    tobi.cookie,
  );
  assert.equal(test.liveCode, false);
  // Held for 72 hours after an email change.
  await database.pool.query(
    `UPDATE users SET email_changed_at = now() WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [TOBI.id],
  );
  await refused(
    await decide(query, 'allow', tobi.cookie, { emailCode: '111111' }),
    409,
    'LIVE_KEY_HELD',
  );
});

test('I-1: a server app’s secret needs the emailed code to be made or rolled; a public app needs none', async () => {
  await refused(
    await call('POST', '/v1/me/developer/apps', { body: appBody() }),
    400,
    'CODE_INVALID',
  );
  const pub = await call('POST', '/v1/me/developer/apps', {
    body: appBody({ kind: 'public', name: 'Phone app' }),
  });
  assert.equal(pub.status, 201);
  const { app } = (await pub.json()).data;
  await call('DELETE', `/v1/me/developer/apps/${app.clientId}`, {
    body: { name: 'Phone app' },
  });
  const made = await call('POST', '/v1/me/developer/apps', {
    body: { ...appBody(), emailCode: await liveCode(ada, ADA) },
  });
  assert.equal(made.status, 201);
  const { clientId } = (await made.json()).data.app;
  await refused(
    await call('POST', `/v1/me/developer/apps/${clientId}/roll-secret`, {
      body: { keepOld: true },
    }),
    400,
    'CODE_INVALID',
  );
});

test('M-4: a suspended app can’t be deleted', async () => {
  const { app } = await tobiApp();
  await database.pool.query(
    `UPDATE oauth_apps SET review_state = 'suspended', state_before_suspension = 'reviewed', suspended_at = now() WHERE client_id = $1`,
    [app.clientId],
  );
  await refused(
    await call('DELETE', `/v1/me/developer/apps/${app.clientId}`, {
      cookie: tobi.cookie,
      body: { name: 'Example Books' },
    }),
    409,
    'OAUTH_APP_STATE',
  );
});

test('logos: an upload is re-encoded, saved on the app and served; anything else is refused', async () => {
  // A 1×1 PNG.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const upload = (body, type) =>
    fetch(`${stack.api}/v1/me/developer/apps/logo`, {
      method: 'PUT',
      headers: { ...browserHeaders(tobi.cookie), 'content-type': type },
      body,
    });
  await refused(await upload('<svg/>', 'image/svg+xml'), 415, 'INVALID_IMAGE');
  const sent = await upload(png, 'image/png');
  assert.equal(sent.status, 201);
  const { id } = (await sent.json()).data;
  assert.match(id, UUID);
  const { app } = await tobiApp({ reviewed: false, logoUploadId: id });
  assert.equal(app.logoUploadId, id);
  const served = await fetch(`${stack.api}/v1/app-logos/${id}.webp`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/webp');
  // Someone else's logo can't be put on your app.
  await refused(
    await call('POST', '/v1/me/developer/apps', {
      body: { ...appBody({ kind: 'public', logoUploadId: id }) },
    }),
    400,
    'VALIDATION_FAILED',
  );
  assert.equal(
    (await fetch(`${stack.api}/v1/app-logos/not-a-logo.webp`)).status,
    404,
  );
});

test('the bad page for an unknown app or an address not registered exactly; never a redirect', async () => {
  const { app } = await tobiApp();
  assert.deepEqual(
    await check(authorizeQuery('app_000000000000000000000000')),
    {
      view: 'bad',
    },
  );
  for (const redirect of [
    `${REDIRECT}/`,
    `${REDIRECT}?next=1`,
    `${REDIRECT}#done`,
    'https://books.example.com:8443/oauth/tipme',
    'https://BOOKS.example.com/oauth/tipme',
    'https://evil.example/oauth/tipme',
    // Registered, but http to localhost works only in test mode.
    'http://localhost:4000/cb',
  ])
    assert.deepEqual(
      await check(authorizeQuery(app.clientId, { redirect_uri: redirect })),
      { view: 'bad' },
      redirect,
    );
  for (const extra of [
    { code_challenge_method: 'plain' },
    { code_challenge: 'short' },
    { response_type: 'token' },
  ])
    assert.deepEqual(await check(authorizeQuery(app.clientId, extra)), {
      view: 'bad',
    });
  const missing = authorizeQuery(app.clientId);
  missing.delete('code_challenge');
  assert.deepEqual(await check(missing), { view: 'bad' });
  // The test-mode localhost address is fine in test mode.
  const local = await check(
    authorizeQuery(app.clientId, {
      redirect_uri: 'http://localhost:4000/cb',
      mode: 'test',
    }),
  );
  assert.equal(local.view, 'ask');
});

test('after the address is proven, errors go back to the app', async () => {
  const { app } = await tobiApp();
  const noState = authorizeQuery(app.clientId);
  noState.delete('state');
  const back = await check(noState);
  assert.equal(back.view, 'auto');
  assert.equal(back.redirect, `${REDIRECT}?error=invalid_request`);
  const scope = await check(
    authorizeQuery(app.clientId, { scope: 'tips:write' }),
  );
  assert.equal(scope.redirect, `${REDIRECT}?error=invalid_scope&state=xyz-123`);
  // A scope the app didn't register is refused too.
  const extra = await check(
    authorizeQuery(app.clientId, { scope: 'payouts:read' }),
  );
  assert.equal(extra.redirect, `${REDIRECT}?error=invalid_scope&state=xyz-123`);
  // A decision on such a link issues nothing: the same error goes back to the app.
  const decided = await decide(
    authorizeQuery(app.clientId, { scope: 'tips:write' }),
    'allow',
  );
  assert.equal(decided.status, 200);
  assert.equal(
    (await decided.json()).data.redirect,
    `${REDIRECT}?error=invalid_scope&state=xyz-123`,
  );
  const noStateDecided = await decide(noState, 'allow');
  assert.equal(noStateDecided.status, 200);
  assert.equal(
    (await noStateDecided.json()).data.redirect,
    `${REDIRECT}?error=invalid_request`,
  );
});

test('signed out: sign in first; suspended: the stopped page', async () => {
  const { app } = await tobiApp();
  const out = await check(authorizeQuery(app.clientId), null);
  assert.equal(out.view, 'signin');
  assert.equal(out.app.name, 'Example Books');
  await database.pool.query(
    `UPDATE oauth_apps SET review_state = 'suspended', state_before_suspension = 'reviewed', suspended_at = now() WHERE client_id = $1`,
    [app.clientId],
  );
  assert.deepEqual(await check(authorizeQuery(app.clientId)), {
    view: 'suspended',
    app: { name: 'Example Books' },
  });
});

test('unreviewed: blocked on someone else’s live account, open on test and to its owner', async () => {
  const { app } = await tobiApp({ reviewed: false });
  const blocked = await check(authorizeQuery(app.clientId));
  assert.equal(blocked.view, 'blocked');
  assert.equal(blocked.back, `${REDIRECT}?error=access_denied&state=xyz-123`);
  const test = await check(authorizeQuery(app.clientId, { mode: 'test' }));
  assert.equal(test.view, 'ask');
  assert.equal(test.mode, 'test');
  assert.equal(test.own, false);
  const own = await check(authorizeQuery(app.clientId), tobi.cookie);
  assert.equal(own.view, 'ask');
  assert.equal(own.own, true);
  assert.equal(own.app.reviewed, false);
});

test('ask, allow, then straight back while nothing new is asked; a new scope asks again', async () => {
  const { app } = await tobiApp();
  const query = authorizeQuery(app.clientId);
  const asked = await check(query);
  assert.equal(asked.view, 'ask');
  assert.equal(asked.handle, ADA.handle);
  assert.deepEqual(asked.scopes, [
    { id: 'pages:read', status: 'ask' },
    { id: 'tips:read', status: 'ask' },
  ]);
  assert.doesNotMatch(JSON.stringify(asked), UUID);

  // Without the browser headers: refused.
  const noCsrf = await call('POST', '/v1/oauth/authorize/decide', {
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
    body: { query: query.toString(), decision: 'allow' },
  });
  assert.equal(noCsrf.status, 403);

  const cancel = await (await decide(query, 'cancel')).json();
  assert.equal(
    cancel.data.redirect,
    `${REDIRECT}?error=access_denied&state=xyz-123`,
  );
  const allowed = await decide(query, 'allow');
  assert.equal(allowed.status, 200);
  const url = new URL((await allowed.json()).data.redirect);
  assert.equal(`${url.origin}${url.pathname}`, REDIRECT);
  assert.equal(url.searchParams.get('state'), 'xyz-123');
  assert.match(url.searchParams.get('code'), /^[0-9A-Za-z]{43}$/);
  const [code] = (
    await database.pool.query('SELECT code_hash, used_at FROM oauth_codes')
  ).rows;
  assert.equal(code.used_at, null);
  assert.notEqual(
    code.code_hash.toString('utf8'),
    url.searchParams.get('code'),
  );

  // Same scopes again: no screen. The check writes nothing (M-3); the page posts decide at once.
  const codesBefore = (await database.pool.query('SELECT 1 FROM oauth_codes'))
    .rows.length;
  const again = await check(query);
  assert.equal(again.view, 'again');
  assert.equal(
    (await database.pool.query('SELECT 1 FROM oauth_codes')).rows.length,
    codesBefore,
  );
  const straight = await decide(query, 'allow');
  assert.match(
    new URL((await straight.json()).data.redirect).searchParams.get('code'),
    /^[0-9A-Za-z]{43}$/,
  );
  // One more scope: the screen marks it new and the rest already allowed.
  const more = await check(
    authorizeQuery(app.clientId, {
      scope: 'pages:read tips:read balance:read',
    }),
  );
  assert.equal(more.view, 'ask');
  assert.deepEqual(more.scopes, [
    { id: 'pages:read', status: 'had' },
    { id: 'tips:read', status: 'had' },
    { id: 'balance:read', status: 'new' },
  ]);
});

test('app fees (F5): the screen shows the fee to a You collect person; a raise asks again with New', async () => {
  const q = (text, values = []) => database.pool.query(text, values);
  const [{ collection_mode: modeBefore }] = (
    await q('SELECT collection_mode FROM profiles WHERE handle = $1', [
      ADA.handle,
    ])
  ).rows;
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE handle = $1`, [
    ADA.handle,
  ]);
  await q(
    `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
     VALUES (gen_random_uuid(), 1000, 'app', clock_timestamp() - interval '1 second', 'Test-only cap.')`,
  );
  await setSwitch(database.pool, 'developer_app_fees', true);
  try {
    const { app } = await tobiApp({ fee: { kind: 'percent', bps: 500 } });
    const query = authorizeQuery(app.clientId);
    const asked = await check(query);
    assert.equal(asked.view, 'ask');
    assert.deepEqual(asked.fee, { kind: 'percent', bps: 500, isNew: false });
    assert.equal(
      (await decide(query, 'allow', ada.cookie, { feeToken: asked.feeToken }))
        .status,
      200,
    );
    const [grant] = (
      await q(
        `SELECT allowed_fee_kind, allowed_fee_bps FROM oauth_grants WHERE revoked_at IS NULL`,
      )
    ).rows;
    assert.deepEqual(grant, {
      allowed_fee_kind: 'percent',
      allowed_fee_bps: 500,
    });
    // Nothing new: straight back.
    assert.equal((await check(query)).view, 'again');
    // The app raises its fee from Settings (F1): not a reviewed field, so it saves at once; the
    // view says fees are open.
    const saved = await call('PATCH', `/v1/me/developer/apps/${app.clientId}`, {
      cookie: tobi.cookie,
      body: { fee: { kind: 'percent', bps: 700 } },
    });
    assert.equal(saved.status, 200);
    const view = (
      await (
        await call('GET', `/v1/me/developer/apps/${app.clientId}`, {
          cookie: tobi.cookie,
        })
      ).json()
    ).data;
    assert.deepEqual(view.fee, { kind: 'percent', bps: 700 });
    assert.equal(view.feesOpen, true);
    const raised = await check(query);
    assert.equal(raised.view, 'ask');
    assert.deepEqual(raised.fee, {
      kind: 'percent',
      bps: 700,
      isNew: true,
      was: { kind: 'percent', bps: 500 },
    });
    // A cut needs nothing.
    await q(`UPDATE oauth_apps SET fee_bps = 300 WHERE client_id = $1`, [
      app.clientId,
    ]);
    assert.equal((await check(query)).view, 'again');
  } finally {
    await setSwitch(database.pool, 'developer_app_fees', false);
    await q(`UPDATE profiles SET collection_mode = $2 WHERE handle = $1`, [
      ADA.handle,
      modeBefore,
    ]);
  }
});

test('I-1: Allow stores only the fee the screen showed; a change meanwhile shows it again; a kind change asks again', async () => {
  const q = (text, values = []) => database.pool.query(text, values);
  const [{ collection_mode: modeBefore }] = (
    await q('SELECT collection_mode FROM profiles WHERE handle = $1', [
      ADA.handle,
    ])
  ).rows;
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE handle = $1`, [
    ADA.handle,
  ]);
  await q(
    `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
     VALUES (gen_random_uuid(), 1000, 'app', clock_timestamp() - interval '1 second', 'Test-only cap.')`,
  );
  await setSwitch(database.pool, 'developer_app_fees', true);
  const grant = async () =>
    (
      await q(
        `SELECT allowed_fee_kind AS kind, allowed_fee_bps AS bps,
                allowed_fee_amount_minor::text AS amount
           FROM oauth_grants WHERE revoked_at IS NULL`,
      )
    ).rows;
  try {
    const { app } = await tobiApp({ fee: { kind: 'percent', bps: 500 } });
    const query = authorizeQuery(app.clientId);
    const shown = await check(query);
    assert.equal(shown.view, 'ask');
    assert.equal(typeof shown.feeToken, 'string');
    // No token, or a wrong one: the screen again, nothing stored.
    for (const extra of [{}, { feeToken: 'x'.repeat(43) }]) {
      const again = await (
        await decide(query, 'allow', ada.cookie, extra)
      ).json();
      assert.equal(again.data.view, 'ask');
    }
    assert.deepEqual(await grant(), []);
    // The owner raises it between the screen and Allow: shown again with 7%, nothing stored.
    await q(`UPDATE oauth_apps SET fee_bps = 700 WHERE client_id = $1`, [
      app.clientId,
    ]);
    const raced = await (
      await decide(query, 'allow', ada.cookie, { feeToken: shown.feeToken })
    ).json();
    assert.equal(raced.data.view, 'ask');
    assert.equal(raced.data.fee.bps, 700);
    assert.deepEqual(await grant(), []);
    // Allowed as shown now.
    const ok = await (
      await decide(query, 'allow', ada.cookie, {
        feeToken: raced.data.feeToken,
      })
    ).json();
    assert.equal(ok.data.view, 'auto');
    assert.deepEqual(await grant(), [
      { kind: 'percent', bps: 700, amount: null },
    ]);
    // A cut: straight back, and Allow there never rewrites what was allowed.
    await q(`UPDATE oauth_apps SET fee_bps = 300 WHERE client_id = $1`, [
      app.clientId,
    ]);
    assert.equal((await check(query)).view, 'again');
    assert.equal((await decide(query, 'allow')).status, 200);
    assert.deepEqual(await grant(), [
      { kind: 'percent', bps: 700, amount: null },
    ]);
    // A fixed ₦200 instead of 7%: cheaper on a ₦5,000 tip, but a different kind is a raise on
    // small tips, so the screen shows again.
    await q(
      `UPDATE oauth_apps SET fee_kind = 'fixed', fee_bps = NULL, fee_amount_minor = 20000
        WHERE client_id = $1`,
      [app.clientId],
    );
    const kind = await check(query);
    assert.equal(kind.view, 'ask');
    assert.equal(kind.fee.isNew, true);
  } finally {
    await setSwitch(database.pool, 'developer_app_fees', false);
    await q(`UPDATE profiles SET collection_mode = $2 WHERE handle = $1`, [
      ADA.handle,
      modeBefore,
    ]);
  }
});

test('F1: a percent above the cap is refused with the board’s words; a fixed fee saves and is cut at checkout', async () => {
  const q = (text, values = []) => database.pool.query(text, values);
  await q(
    `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
     VALUES (gen_random_uuid(), 1000, 'app', clock_timestamp() - interval '1 second', 'Test-only cap.')`,
  );
  const { app } = await tobiApp({ fee: { kind: 'percent', bps: 500 } });
  const patch = (fee) =>
    call('PATCH', `/v1/me/developer/apps/${app.clientId}`, {
      cookie: tobi.cookie,
      body: { fee },
    });
  const over = await patch({ kind: 'percent', bps: 1001 });
  assert.equal(over.status, 422);
  const body = await over.json();
  assert.equal(body.error.code, 'APP_FEE_TOO_HIGH');
  assert.equal(
    body.error.message,
    'That’s above the cap TipMe sets. Lower it to the cap or under.',
  );
  const [{ fee_bps }] = (
    await q('SELECT fee_bps FROM oauth_apps WHERE client_id = $1', [
      app.clientId,
    ])
  ).rows;
  assert.equal(fee_bps, 500, 'nothing saved');
  assert.equal((await patch({ kind: 'percent', bps: 1000 })).status, 200);
  // Approved default 5: a fixed fee is never refused; on a small tip it is cut to the cap.
  assert.equal((await patch({ kind: 'fixed', amount: '500000' })).status, 200);
});

/** I-3 (owner, 21 Dec 2026, option 1): Tobi's collection mode for one test, put back after. */
async function tobiMode(mode, run) {
  const [{ collection_mode: before }] = (
    await database.pool.query(
      'SELECT collection_mode FROM profiles WHERE id = $1',
      [TOBI.id],
    )
  ).rows;
  await database.pool.query(
    'UPDATE profiles SET collection_mode = $2 WHERE id = $1',
    [TOBI.id, mode],
  );
  try {
    return await run();
  } finally {
    await database.pool.query(
      'UPDATE profiles SET collection_mode = $2 WHERE id = $1',
      [TOBI.id, before],
    );
  }
}

test('I-3 (round 6): an owner not on You collect can’t save a fee, with the board’s words; none saves; Ops sees it', async () => {
  await tobiMode('direct', async () => {
    const made = await call('POST', '/v1/me/developer/apps', {
      cookie: tobi.cookie,
      body: {
        ...appBody({ kind: 'public', fee: { kind: 'percent', bps: 500 } }),
      },
    });
    assert.equal(made.status, 422);
    const refused = await made.json();
    assert.equal(refused.error.code, 'APP_FEE_OWNER_NOT_COLLECT');
    assert.equal(
      refused.error.message,
      'Move to You collect to add a fee. Ask us from Get help and we’ll move your account.',
    );
    const { app } = await tobiApp({ kind: 'public' });
    assert.equal(app.ownerOnCollect, false);
    const patch = (fee) =>
      call('PATCH', `/v1/me/developer/apps/${app.clientId}`, {
        cookie: tobi.cookie,
        body: { fee },
      });
    assert.equal((await patch({ kind: 'fixed', amount: '20000' })).status, 422);
    assert.equal((await patch({ kind: 'none' })).status, 200);
    const ops = await findAppForOps(database.db, app.clientId);
    assert.equal(ops.app.ownerOnCollect, false);
  });
  await truncateOAuthApps(database.pool);
  await tobiMode('collect', async () => {
    const { app } = await tobiApp({
      kind: 'public',
      fee: { kind: 'percent', bps: 500 },
    });
    assert.equal(app.ownerOnCollect, true);
    assert.deepEqual(app.fee, { kind: 'percent', bps: 500 });
    assert.equal(
      (await findAppForOps(database.db, app.clientId)).app.ownerOnCollect,
      true,
    );
  });
});

test('App earnings (F2, F4): the owner reads zeros before any fee and the CSV header; anyone else 404', async () => {
  const { app } = await tobiApp();
  const base = `/v1/me/developer/apps/${app.clientId}/earnings`;
  const read = await call('GET', base, { cookie: tobi.cookie });
  assert.equal(read.status, 200);
  const { data } = await read.json();
  assert.equal(data.open, false);
  assert.equal(data.readyMinor, '0');
  assert.equal(data.balanceMinor, '0');
  assert.deepEqual(data.latest, []);
  const fees = await call('GET', `${base}/fees`, { cookie: tobi.cookie });
  assert.deepEqual((await fees.json()).data, { lines: [], nextCursor: null });
  const csv = await call('GET', `${base}/fees.csv`, { cookie: tobi.cookie });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(await csv.text(), /^\ufeff?When,Tip,Page,/);
  for (const path of [base, `${base}/fees`, `${base}/fees.csv`])
    await refused(await call('GET', path), 404, 'OAUTH_APP_NOT_FOUND');
  // F3 (owner, 21 Dec 2026): Withdraw is a payout from the owner's receive-only account. Tobi has
  // none yet; anyone else's request is about an app that isn't theirs.
  const withdraw = (cookie) =>
    call('POST', `${base}/withdrawals`, {
      cookie,
      headers: { ...browserHeaders(cookie), 'idempotency-key': randomUUID() },
      body: { amountMinor: '200000' },
    });
  await refused(await withdraw(tobi.cookie), 409, 'PAYOUT_SETUP_NEEDED');
  await refused(await withdraw(ada.cookie), 404, 'OAUTH_APP_NOT_FOUND');
  const keyless = await call('POST', `${base}/withdrawals`, {
    cookie: tobi.cookie,
    body: { amountMinor: '200000' },
  });
  assert.equal(keyless.status, 400);
});

test('M-3: turning developer_api or oauth_apps off never freezes App earnings already earned', async () => {
  const { app } = await tobiApp();
  const base = `/v1/me/developer/apps/${app.clientId}/earnings`;
  await setSwitch(database.pool, 'developer_api', false);
  await setSwitch(database.pool, 'oauth_apps', false);
  try {
    const read = await call('GET', base, { cookie: tobi.cookie });
    assert.equal(read.status, 200);
    const fees = await call('GET', `${base}/fees`, { cookie: tobi.cookie });
    assert.equal(fees.status, 200);
    const withdraw = await call('POST', `${base}/withdrawals`, {
      cookie: tobi.cookie,
      headers: {
        ...browserHeaders(tobi.cookie),
        'idempotency-key': randomUUID(),
      },
      body: { amountMinor: '200000' },
    });
    // Reaches the withdrawal itself (no receive-only account yet), not a closed-switch refusal.
    await refused(withdraw, 409, 'PAYOUT_SETUP_NEEDED');
  } finally {
    await setSwitch(database.pool, 'developer_api', true);
    await setSwitch(database.pool, 'oauth_apps', true);
  }
});

test('M-9: an App earnings withdrawal clears the owner’s partner-quote cache, as a tip withdrawal does', async (t) => {
  const redis = new Redis(REDIS_URL);
  t.after(() => redis.quit());
  const version = async () =>
    Number(
      (await redis.get(`pq1:${stack.prefix}:mock:${TOBI.id}:version`)) ?? 0,
    );
  const { app } = await tobiApp();
  const before = await version();
  const withdraw = await call(
    'POST',
    `/v1/me/developer/apps/${app.clientId}/earnings/withdrawals`,
    {
      cookie: tobi.cookie,
      headers: {
        ...browserHeaders(tobi.cookie),
        'idempotency-key': randomUUID(),
      },
      body: { amountMinor: '200000' },
    },
  );
  await refused(withdraw, 409, 'PAYOUT_SETUP_NEEDED');
  // Before the request (it spends from the same account); after too when one is made.
  assert.ok((await version()) > before);
});

test('with the withdrawal PIN on, an App earnings withdrawal asks for it', async (t) => {
  t.after(() => setSwitch(database.pool, 'withdrawal_pin', false));
  const { app } = await tobiApp();
  await setSwitch(database.pool, 'withdrawal_pin', true);
  const withdraw = (body) =>
    call('POST', `/v1/me/developer/apps/${app.clientId}/earnings/withdrawals`, {
      cookie: tobi.cookie,
      headers: {
        ...browserHeaders(tobi.cookie),
        'idempotency-key': randomUUID(),
      },
      body: { amountMinor: '200000', ...body },
    });
  await refused(await withdraw({}), 409, 'WITHDRAWAL_PIN_NOT_SET');
  await refused(await withdraw({ pin: '4826' }), 409, 'WITHDRAWAL_PIN_NOT_SET');
  await refused(await withdraw({ pin: '48261' }), 400, 'VALIDATION_FAILED');
});

test('a decision for an app suspended after the check is the stopped page', async () => {
  const { app } = await tobiApp();
  const query = authorizeQuery(app.clientId);
  assert.equal((await check(query)).view, 'ask');
  await database.pool.query(
    `UPDATE oauth_apps SET review_state = 'suspended', state_before_suspension = 'reviewed', suspended_at = now() WHERE client_id = $1`,
    [app.clientId],
  );
  const answer = await (await decide(query, 'allow')).json();
  assert.equal(answer.data.view, 'suspended');
  const { rows } = await database.pool.query('SELECT 1 FROM oauth_grants');
  assert.equal(rows.length, 0);
});

test('apps: the secret once, the plan limit, changes waiting on a reviewed app, delete by name', async () => {
  const made = await call('POST', '/v1/me/developer/apps', {
    body: { ...appBody(), emailCode: await liveCode(ada, ADA) },
  });
  assert.equal(made.status, 201);
  assert.equal(made.headers.get('cache-control'), 'no-store');
  const { data } = await made.json();
  assert.match(data.clientSecret, /^tm_cs_/);
  assert.match(data.app.clientId, /^app_[0-9A-Za-z]{24}$/);
  const list = await (await call('GET', '/v1/me/developer/apps')).json();
  assert.equal(list.data.apps.length, 1);
  assert.equal(list.data.limit, 1);
  assert.doesNotMatch(JSON.stringify(list), /tm_cs_/);
  assert.doesNotMatch(JSON.stringify(list), UUID);
  // Free allows one app.
  await refused(
    await call('POST', '/v1/me/developer/apps', {
      body: {
        ...appBody({ name: 'Two' }),
        emailCode: await liveCode(ada, ADA),
      },
    }),
    403,
    'APP_LIMIT_REACHED',
  );
  // Reviewed: a scope change waits for review; the live scopes stay.
  await database.pool.query(
    `UPDATE oauth_apps SET review_state = 'reviewed', reviewed_at = now() WHERE client_id = $1`,
    [data.app.clientId],
  );
  const edited = await call(
    'PATCH',
    `/v1/me/developer/apps/${data.app.clientId}`,
    {
      body: { scopes: ['pages:read', 'payouts:read'] },
    },
  );
  assert.equal(edited.status, 200);
  const saved = (await edited.json()).data.app;
  assert.deepEqual(saved.scopes, appBody().scopes);
  assert.deepEqual(saved.pendingRevision.scopes, [
    'pages:read',
    'payouts:read',
  ]);
  // Someone else's app is unknown.
  await refused(
    await call('GET', `/v1/me/developer/apps/${data.app.clientId}`, {
      cookie: tobi.cookie,
    }),
    404,
    'OAUTH_APP_NOT_FOUND',
  );
  // Roll: a new secret once.
  const rolled = await call(
    'POST',
    `/v1/me/developer/apps/${data.app.clientId}/roll-secret`,
    { body: { keepOld: true, emailCode: await liveCode(ada, ADA, '654321') } },
  );
  assert.equal(rolled.status, 200);
  const roll = (await rolled.json()).data;
  assert.match(roll.clientSecret, /^tm_cs_/);
  assert.notEqual(roll.clientSecret, data.clientSecret);
  // Delete needs the name typed exactly.
  await refused(
    await call('DELETE', `/v1/me/developer/apps/${data.app.clientId}`, {
      body: { name: 'example books' },
    }),
    400,
    'VALIDATION_FAILED',
  );
  const gone = await call(
    'DELETE',
    `/v1/me/developer/apps/${data.app.clientId}`,
    {
      body: { name: 'Example Books' },
    },
  );
  assert.equal(gone.status, 204);
  assert.equal(
    (await (await call('GET', '/v1/me/developer/apps')).json()).data.apps
      .length,
    0,
  );
});

test('send for review needs a note; the app shows under review', async () => {
  const { app } = await tobiApp({ reviewed: false });
  await refused(
    await call('POST', `/v1/me/developer/apps/${app.clientId}/review`, {
      cookie: tobi.cookie,
      body: { note: '' },
    }),
    400,
    'VALIDATION_FAILED',
  );
  const sent = await call(
    'POST',
    `/v1/me/developer/apps/${app.clientId}/review`,
    {
      cookie: tobi.cookie,
      body: { note: 'Ready for a look. Test login: none needed.' },
    },
  );
  assert.equal(sent.status, 200);
  assert.equal((await sent.json()).data.reviewState, 'under');
});

test('connected apps: only the person’s own; revoke ends it; remove hides a suspended one', async () => {
  const { app } = await tobiApp();
  const query = authorizeQuery(app.clientId);
  assert.equal((await decide(query, 'allow')).status, 200);
  const mine = (await (await call('GET', '/v1/me/connected-apps')).json()).data;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].appName, 'Example Books');
  assert.match(mine[0].grant, /^grant_[0-9A-Za-z]{24}$/);
  assert.deepEqual(mine[0].scopes, ['pages:read', 'tips:read']);
  assert.doesNotMatch(JSON.stringify(mine), UUID);
  const theirs = (
    await (
      await call('GET', '/v1/me/connected-apps', { cookie: tobi.cookie })
    ).json()
  ).data;
  assert.deepEqual(theirs, []);
  // Tobi can't revoke Ada's connection.
  await refused(
    await call('POST', `/v1/me/connected-apps/${mine[0].grant}/revoke`, {
      cookie: tobi.cookie,
    }),
    404,
    'NOT_FOUND',
  );
  const revoked = await call(
    'POST',
    `/v1/me/connected-apps/${mine[0].grant}/revoke`,
  );
  assert.equal(revoked.status, 200);
  const [grant] = (
    await database.pool.query(
      'SELECT revoked_at, revoked_reason FROM oauth_grants',
    )
  ).rows;
  assert.ok(grant.revoked_at);
  assert.equal(grant.revoked_reason, 'user');
  assert.deepEqual(
    (await (await call('GET', '/v1/me/connected-apps')).json()).data,
    [],
  );
});

test("I-2 and I-4: an app's checkouts take no Pay while oauth_apps is off or the app is paused on the account", async () => {
  await setSwitch(database.pool, 'live_payments', true);
  const { app } = await tobiApp();
  for (const mode of ['live', 'test'])
    assert.equal(
      (await decide(authorizeQuery(app.clientId, { mode }), 'allow')).status,
      200,
      mode,
    );
  const grants = Object.fromEntries(
    (
      await database.pool.query(
        'SELECT mode, id FROM oauth_grants WHERE user_id = $1',
        [ADA.userId],
      )
    ).rows.map((row) => [row.mode, row.id]),
  );
  const input = (grantUuid) => ({
    userId: ADA.userId,
    keyUuid: null,
    grantUuid,
    profileId: ADA.id,
    amountMinor: 500000n,
    supporterName: null,
    message: null,
    returnUrl: null,
    metadata: {},
    now: new Date(),
  });
  const live = await createApiCheckout(database.db, input(grants.live));
  const sandbox = await createTestCheckout(database.db, input(grants.test));
  // The hosted page names the app on its sharing line (owner, 20 Dec 2026, board C1).
  const [{ name }] = (
    await database.pool.query(
      'SELECT name FROM oauth_apps WHERE client_id = $1',
      [app.clientId],
    )
  ).rows;
  const shown = await (
    await fetch(`${stack.api}/v1/hosted-checkouts/${live.publicId}`, {
      headers: { origin: WEB },
    })
  ).json();
  assert.equal(shown.data.appName, name);
  assert.equal(shown.data.viaApp, true);
  assert.equal(shown.data.message, null);
  const pay = () =>
    fetch(`${stack.api}/v1/hosted-checkouts/${live.publicId}/pay`, {
      method: 'POST',
      headers: { origin: WEB },
    });
  await setSwitch(database.pool, 'oauth_apps', false);
  await refused(await pay(), 409, 'TIPPING_NOT_OPEN');
  await refused(
    await fetch(`${stack.api}/v1/test-checkouts/${sandbox.publicId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify({ outcome: 'pay' }),
    }),
    409,
    'TIPPING_NOT_OPEN',
  );
  await setSwitch(database.pool, 'oauth_apps', true);
  await database.pool.query(
    `UPDATE oauth_grants SET paused_until = now() + interval '24 hours' WHERE id = $1`,
    [grants.live],
  );
  await refused(await pay(), 409, 'TIPPING_NOT_OPEN');
  const { rows } = await database.pool.query(
    'SELECT status FROM api_checkouts WHERE public_id = $1',
    [live.publicId],
  );
  assert.equal(rows[0].status, 'pending');
});

// ---- Fix round 2 (re-review 1 of #558) ----

const liveHook = async (clientId) =>
  (
    await database.pool.query(
      `SELECT e.url FROM webhook_endpoints e JOIN oauth_apps a ON a.id = e.app_id
        WHERE a.client_id = $1 AND e.mode = 'live' AND e.deleted_at IS NULL`,
      [clientId],
    )
  ).rows[0]?.url ?? null;
const webhookNotices = async () =>
  Number(
    (
      await database.pool.query(
        `SELECT count(*) AS n FROM mail_messages WHERE type = 'developer_live_key_made'
          AND dedupe_key LIKE 'developer_live_key_made:app_webhook:%'`,
      )
    ).rows[0].n,
  );

test('round 2: a live webhook address is set only with the emailed code, held 72 h after an email change, with a notice', async () => {
  const { app } = await tobiApp({ reviewed: false });
  const patch = (body) =>
    call('PATCH', `/v1/me/developer/apps/${app.clientId}`, {
      cookie: tobi.cookie,
      body,
    });
  const before = await webhookNotices();
  // A session alone: refused, and nothing changes.
  await refused(
    await patch({ webhookUrlLive: 'https://attacker.example.net/hook' }),
    400,
    'CODE_INVALID',
  );
  assert.equal(await liveHook(app.clientId), null);
  // A public app made with a live webhook address needs the code too.
  await refused(
    await call('POST', '/v1/me/developer/apps', {
      cookie: tobi.cookie,
      body: appBody({
        kind: 'public',
        name: 'Phone Books',
        webhookUrlLive: 'https://attacker.example.net/hook',
      }),
    }),
    400,
    'CODE_INVALID',
  );
  // Test mode is unchanged: no code.
  assert.equal(
    (await patch({ webhookUrlTest: 'https://books.example.com/test-hooks' }))
      .status,
    200,
  );
  // With the code: set, and the account is told (the host only).
  const code = await liveCode(tobi, TOBI, '135790');
  const set = await patch({
    webhookUrlLive: 'https://hooks.example.com/tipme',
    emailCode: code,
  });
  assert.equal(set.status, 200);
  assert.equal(await liveHook(app.clientId), 'https://hooks.example.com/tipme');
  assert.equal((await webhookNotices()) - before, 1);
  // Changing it again needs a new code; the same address again, or removing it, doesn't.
  await refused(
    await patch({ webhookUrlLive: 'https://attacker.example.net/hook' }),
    400,
    'CODE_INVALID',
  );
  assert.equal(
    (await patch({ webhookUrlLive: 'https://hooks.example.com/tipme' })).status,
    200,
  );
  assert.equal(
    (await patch({ name: 'Example Books 2' })).status,
    200,
    'other edits need no code',
  );
  assert.equal((await patch({ webhookUrlLive: null })).status, 200);
  assert.equal(await liveHook(app.clientId), null);
  // Held for 72 hours after an email change, even with a code.
  const held = await liveCode(tobi, TOBI, '246802');
  await database.pool.query(
    `UPDATE users SET email_changed_at = now() WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [TOBI.id],
  );
  await refused(
    await patch({
      webhookUrlLive: 'https://hooks.example.com/tipme',
      emailCode: held,
    }),
    409,
    'LIVE_KEY_HELD',
  );
  assert.equal(await liveHook(app.clientId), null);
});

test('round 2: only a working app’s logo is served; a suspended, deleted or unsaved one is 404', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const upload = async () =>
    (
      await (
        await fetch(`${stack.api}/v1/me/developer/apps/logo`, {
          method: 'PUT',
          headers: {
            ...browserHeaders(tobi.cookie),
            'content-type': 'image/png',
          },
          body: png,
        })
      ).json()
    ).data.id;
  const served = async (id) =>
    (await fetch(`${stack.api}/v1/app-logos/${id}.webp`)).status;
  const fresh = await upload();
  // The form previews the picture itself and uploads it on save (round 2): an upload no app names
  // isn't public.
  assert.equal(await served(fresh), 404, 'not on an app yet');
  const { app } = await tobiApp({ reviewed: false, logoUploadId: fresh });
  const live = await fetch(`${stack.api}/v1/app-logos/${fresh}.webp`);
  assert.equal(live.status, 200);
  // Short-lived in caches, so a stop takes effect within minutes.
  assert.doesNotMatch(live.headers.get('cache-control'), /immutable/);
  await database.pool.query(
    `UPDATE oauth_apps SET review_state = 'suspended', suspended_at = now() WHERE client_id = $1`,
    [app.clientId],
  );
  assert.equal(await served(fresh), 404, 'suspended');
  await database.pool.query(
    `UPDATE oauth_apps SET review_state = 'draft', suspended_at = NULL, deleted_at = now() WHERE client_id = $1`,
    [app.clientId],
  );
  assert.equal(await served(fresh), 404, 'deleted');
});
