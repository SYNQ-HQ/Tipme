import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  createOAuthApp,
  DEMO_PROFILES,
  findAppByClientId,
  issueCode,
  listApiRequests,
  mailSealing,
  seedDemoProfiles,
  startGrant,
  suspendApp,
} from '../../packages/database/dist/index.js';
import {
  Redis,
  REDIS_URL,
  revokeAllApiKeys,
  setSwitch,
  truncateOAuthApps,
  startPublicStack,
  WEB,
} from './helpers.mjs';

// Public API step 8, Tasks 4 and 5: "Connect with TipMe". The token and revoke endpoints (RFC 6749,
// PKCE, RFC 7009) and an app's token on the public API: one account, one mode, its grant's scopes,
// refused once revoked, suspended or unreviewed on someone else's live account. Made-up apps and the
// demo pages only; no payment partner is called.

const [ADA, TOBI] = DEMO_PROFILES;
const REDIRECT = 'https://books.example.com/oauth/tipme';
const RETURN = 'https://books.example.com/thanks';
const sealing = mailSealing(Buffer.alloc(32, 7));

/**
 * The limits count calls per clock minute. If the minute turned while `run` was counting, its calls
 * fell in two windows and prove nothing, so it runs again; `run` makes its own app, so its count
 * starts at zero each time.
 */
async function withinOneMinute(run) {
  const minute = () => Math.floor(Date.now() / 60_000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const started = minute();
    const result = await run();
    if (minute() === started) return result;
  }
  throw new Error('the clock minute turned in each of 3 runs');
}

/** `count` calls to /v1/me, 20 at a time: how many got each status, and one refused answer. */
async function manyCalls(token, count) {
  const statuses = {};
  let refusal;
  for (let sent = 0; sent < count; sent += 20) {
    const answers = await Promise.all(
      Array.from({ length: Math.min(20, count - sent) }, () =>
        call('/v1/me', token),
      ),
    );
    for (const answer of answers) {
      statuses[answer.status] = (statuses[answer.status] ?? 0) + 1;
      if (answer.status === 200) await answer.arrayBuffer();
      else if (refusal) await answer.arrayBuffer();
      else refusal = answer;
    }
  }
  return { statuses, refusal };
}

let database;
let stack;
let redis;
before(async () => {
  redis = new Redis(REDIS_URL);
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startPublicStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, API_PUBLIC_ORIGIN: 'https://api.example.test' },
  });
});
after(async () => {
  redis.disconnect();
  await stack.stop();
  await database.close();
});
beforeEach(async () => {
  await revokeAllApiKeys(database.pool);
  // Everything that points at an app or grant goes with it (this file's own rows).
  await truncateOAuthApps(database.pool);
  // Room for this file's apps on Ada's plan (the default is 1 on Free).
  await database.pool.query('DELETE FROM developer_limits');
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     SELECT plan, 'oauth_apps', 20, 'Test' FROM unnest(ARRAY['free', 'pro', 'business_pro']) AS plan`,
  );
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  await setSwitch(database.pool, 'oauth_apps', true);
});

const appInput = (extra = {}) => ({
  name: 'Example Books',
  logoUploadId: null,
  kind: 'server',
  website: 'https://books.example.com',
  privacyUrl: 'https://books.example.com/privacy',
  redirectUris: [REDIRECT],
  returnUrls: [RETURN],
  scopes: ['pages:read', 'tips:read', 'balance:read', 'checkouts:write'],
  webhookUrlTest: null,
  webhookUrlLive: null,
  description: '',
  ...extra,
});

/** A new app owned by Ada; reviewed unless told otherwise. */
async function newApp({ reviewed = true, ...extra } = {}) {
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: ADA.userId,
    input: appInput(extra),
  });
  if (reviewed)
    await database.pool.query(
      `UPDATE oauth_apps SET review_state = 'reviewed', reviewed_at = now() WHERE client_id = $1`,
      [made.app.clientId],
    );
  return {
    clientId: made.app.clientId,
    secret: made.clientSecret,
    record: await findAppByClientId(database.db, made.app.clientId),
  };
}

const verifierOf = () => randomBytes(32).toString('base64url');
const challengeOf = (v) => createHash('sha256').update(v).digest('base64url');

/** What the consent page's Allow does (Task 6): a grant and a code for it. */
async function allowed(app, { user = ADA, mode = 'live', scopes } = {}) {
  const given = scopes ?? app.record.scopes;
  const grant = await startGrant(database.db, {
    app: app.record,
    userId: user.userId,
    mode,
    scopes: given,
  });
  const verifier = verifierOf();
  const code = await issueCode(database.db, {
    grantUuid: grant.uuid,
    redirectUri: REDIRECT,
    codeChallenge: challengeOf(verifier),
    scopes: given,
  });
  return { grant, code, verifier };
}

const basic = (app) =>
  `Basic ${Buffer.from(`${app.clientId}:${app.secret}`).toString('base64')}`;

const post = (path, form, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...headers,
    },
    body: new URLSearchParams(form).toString(),
  });

async function exchange(app, flow, extra = {}) {
  return post(
    '/oauth/token',
    {
      grant_type: 'authorization_code',
      code: flow.code,
      redirect_uri: REDIRECT,
      code_verifier: flow.verifier,
      ...extra,
    },
    app.secret ? { authorization: basic(app) } : {},
  );
}

/** Tokens for a fresh grant, straight through the token endpoint. */
async function tokensFor(app, options) {
  const response = await exchange(app, await allowed(app, options));
  assert.equal(response.status, 200);
  return response.json();
}

const call = (path, token, init = {}) =>
  fetch(`${stack.api}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });

async function oauthError(response, status, code) {
  assert.equal(response.status, status, code);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort().slice(0, 1), ['error']);
  assert.equal(body.error, code);
}

async function refused(response, status, code) {
  assert.equal(response.status, status, code);
  const { error } = await response.json();
  assert.equal(error.code, code);
}

test('code, token, refresh; a used refresh token revokes the grant', async () => {
  const app = await newApp();
  const flow = await allowed(app);
  const response = await exchange(app, flow);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const tokens = await response.json();
  assert.match(tokens.access_token, /^tm_oat_[0-9A-Za-z]+$/);
  assert.match(tokens.refresh_token, /^tm_ort_[0-9A-Za-z]+$/);
  assert.equal(tokens.token_type, 'Bearer');
  assert.equal(tokens.expires_in, 3600);
  assert.equal(tokens.mode, 'live');
  assert.equal(tokens.scope, app.record.scopes.join(' '));
  assert.match(tokens.account, /^acct_[0-9A-Za-z]{24}$/);

  const me = await call('/v1/me', tokens.access_token);
  assert.equal(me.status, 200);
  const { data } = await me.json();
  assert.equal(data.key, null);
  assert.equal(data.app.id, app.clientId);
  assert.equal(data.app.name, 'Example Books');
  assert.equal(data.account.id, tokens.account);
  assert.equal(data.account.handle, ADA.handle);
  assert.equal(data.limits.requests_per_minute, 600);

  // The code works once.
  await oauthError(await exchange(app, flow), 400, 'invalid_grant');
});

test('refresh rotates; presenting the old refresh token again revokes everything', async () => {
  const app = await newApp();
  const tokens = await tokensFor(app);
  const rotate = (refresh) =>
    post(
      '/oauth/token',
      { grant_type: 'refresh_token', refresh_token: refresh },
      { authorization: basic(app) },
    );
  const first = await rotate(tokens.refresh_token);
  assert.equal(first.status, 200);
  const pair = await first.json();
  assert.equal((await call('/v1/me', pair.access_token)).status, 200);
  await oauthError(await rotate(tokens.refresh_token), 400, 'invalid_grant');
  await refused(await call('/v1/me', pair.access_token), 401, 'GRANT_REVOKED');
  await oauthError(await rotate(pair.refresh_token), 400, 'invalid_grant');
});

test('the exchange checks the redirect URI exactly and the PKCE verifier', async () => {
  const app = await newApp();
  const flow = await allowed(app);
  for (const redirect of [
    `${REDIRECT}/`,
    `${REDIRECT}?x=1`,
    'https://books.example.com:8443/oauth/tipme',
  ])
    await oauthError(
      await exchange(app, flow, { redirect_uri: redirect }),
      400,
      'invalid_grant',
    );
  await oauthError(
    await exchange(app, flow, { code_verifier: verifierOf() }),
    400,
    'invalid_grant',
  );
  // Neither used the code.
  assert.equal((await exchange(app, flow)).status, 200);
});

test('client authentication: server apps send their secret, public apps none', async () => {
  const app = await newApp();
  const flow = await allowed(app);
  const form = {
    grant_type: 'authorization_code',
    code: flow.code,
    redirect_uri: REDIRECT,
    code_verifier: flow.verifier,
  };
  await oauthError(
    await post('/oauth/token', { ...form, client_id: app.clientId }),
    401,
    'invalid_client',
  );
  await oauthError(
    await post('/oauth/token', form, {
      authorization: basic({ ...app, secret: `${app.secret}x` }),
    }),
    401,
    'invalid_client',
  );
  await oauthError(
    await post('/oauth/token', {
      ...form,
      client_id: 'app_000000000000000000000000',
      client_secret: app.secret,
    }),
    401,
    'invalid_client',
  );
  // The secret in the form works as Basic does.
  const ok = await post('/oauth/token', {
    ...form,
    client_id: app.clientId,
    client_secret: app.secret,
  });
  assert.equal(ok.status, 200);

  const open = await newApp({ kind: 'public' });
  assert.equal(open.secret, null);
  const publicFlow = await allowed(open);
  const publicForm = {
    grant_type: 'authorization_code',
    code: publicFlow.code,
    redirect_uri: REDIRECT,
    code_verifier: publicFlow.verifier,
    client_id: open.clientId,
  };
  await oauthError(
    await post('/oauth/token', { ...publicForm, client_secret: 'tm_cs_guess' }),
    401,
    'invalid_client',
  );
  assert.equal((await post('/oauth/token', publicForm)).status, 200);
});

test('bad requests: JSON bodies, unknown grant types, missing fields', async () => {
  const app = await newApp();
  const json = await fetch(`${stack.api}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: basic(app) },
    body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: 'x' }),
  });
  await oauthError(json, 400, 'invalid_request');
  await oauthError(
    await post(
      '/oauth/token',
      { grant_type: 'password' },
      { authorization: basic(app) },
    ),
    400,
    'unsupported_grant_type',
  );
  await oauthError(
    await post(
      '/oauth/token',
      { grant_type: 'authorization_code' },
      { authorization: basic(app) },
    ),
    400,
    'invalid_request',
  );
});

test('revoke ends the grant; unknown tokens still answer 200', async () => {
  const app = await newApp();
  const tokens = await tokensFor(app);
  const unknown = await post(
    '/oauth/revoke',
    { token: 'tm_oat_nothing' },
    { authorization: basic(app) },
  );
  assert.equal(unknown.status, 200);
  assert.equal((await call('/v1/me', tokens.access_token)).status, 200);
  // Another app can't revoke this app's token.
  const other = await newApp({ name: 'Other' });
  await post(
    '/oauth/revoke',
    { token: tokens.access_token },
    { authorization: basic(other) },
  );
  assert.equal((await call('/v1/me', tokens.access_token)).status, 200);

  const done = await post(
    '/oauth/revoke',
    { token: tokens.refresh_token, token_type_hint: 'refresh_token' },
    { authorization: basic(app) },
  );
  assert.equal(done.status, 200);
  await refused(
    await call('/v1/me', tokens.access_token),
    401,
    'GRANT_REVOKED',
  );
});

test('switch off: the endpoints are 404 and tokens are refused as unknown keys', async () => {
  const app = await newApp();
  const tokens = await tokensFor(app);
  await setSwitch(database.pool, 'oauth_apps', false);
  await refused(
    await post(
      '/oauth/token',
      { grant_type: 'refresh_token', refresh_token: tokens.refresh_token },
      { authorization: basic(app) },
    ),
    404,
    'NOT_FOUND',
  );
  await refused(
    await post('/oauth/revoke', { token: tokens.access_token }),
    404,
    'NOT_FOUND',
  );
  await refused(
    await call('/v1/me', tokens.access_token),
    401,
    'UNAUTHENTICATED',
  );
});

test('a token reads its own account only, in its own mode', async () => {
  const app = await newApp();
  const live = await tokensFor(app);
  assert.equal(
    (await call(`/v1/pages/${ADA.handle}`, live.access_token)).status,
    200,
  );
  await refused(
    await call(`/v1/pages/${TOBI.handle}`, live.access_token),
    403,
    'PAGE_NOT_YOURS',
  );

  // Tobi connects the same (reviewed) app: Tobi's token sees Tobi's page, never Ada's.
  const tobi = await tokensFor(app, { user: TOBI });
  assert.notEqual(tobi.account, live.account);
  assert.equal(
    (await call(`/v1/pages/${TOBI.handle}`, tobi.access_token)).status,
    200,
  );
  await refused(
    await call(`/v1/pages/${ADA.handle}`, tobi.access_token),
    403,
    'PAGE_NOT_YOURS',
  );

  const test = await tokensFor(app, { mode: 'test' });
  const balance = await call('/v1/balance', test.access_token);
  assert.equal(balance.status, 200);
  assert.equal((await balance.json()).data.mode, 'test');
  // Live closed: the live token is refused, the test one still answers.
  await setSwitch(database.pool, 'developer_api', false);
  await refused(await call('/v1/me', live.access_token), 503, 'API_CLOSED');
  assert.equal((await call('/v1/me', test.access_token)).status, 200);
});

test('scopes: an app does no more than a key with the same scopes', async () => {
  const app = await newApp();
  const tokens = await tokensFor(app, { scopes: ['pages:read'] });
  await refused(
    await call('/v1/balance', tokens.access_token),
    403,
    'INSUFFICIENT_SCOPE',
  );
  await refused(
    await call('/v1/tips', tokens.access_token),
    403,
    'INSUFFICIENT_SCOPE',
  );
  // A browser origin is not refused (public apps hold their token by design).
  const page = await call(`/v1/pages/${ADA.handle}`, tokens.access_token, {
    headers: { origin: 'https://books.example.com' },
  });
  assert.equal(page.status, 200);
});

test('suspended app, unreviewed app on another live account', async () => {
  const app = await newApp();
  const tokens = await tokensFor(app);
  await suspendApp(database.db, {
    clientId: app.clientId,
    staffUserId: TOBI.userId,
    reason: 'Testing a suspension',
  });
  await refused(
    await call('/v1/me', tokens.access_token),
    403,
    'APP_SUSPENDED',
  );

  const unreviewed = await newApp({ reviewed: false, name: 'Draft app' });
  // Its owner's own live account works, and anyone's test account.
  const own = await tokensFor(unreviewed);
  assert.equal((await call('/v1/me', own.access_token)).status, 200);
  const tobiTest = await tokensFor(unreviewed, { user: TOBI, mode: 'test' });
  assert.equal((await call('/v1/me', tobiTest.access_token)).status, 200);
  // Someone else's live account: refused (approval withdrawn, or a grant made before it was).
  const tobiLive = await tokensFor(unreviewed, { user: TOBI });
  await refused(
    await call('/v1/me', tobiLive.access_token),
    403,
    'APP_NOT_REVIEWED',
  );
});

test('the request log shows the app, never a token', async () => {
  const app = await newApp();
  const tokens = await tokensFor(app);
  assert.equal((await call('/v1/me', tokens.access_token)).status, 200);
  let rows = [];
  for (let i = 0; i < 50 && rows.length === 0; i++) {
    rows = (
      await database.pool.query(
        `SELECT l.* FROM api_request_log l JOIN oauth_grants g ON g.id = l.grant_id
          JOIN oauth_apps a ON a.id = g.app_id WHERE a.client_id = $1`,
        [app.clientId],
      )
    ).rows;
    if (rows.length === 0) await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(rows.length, 1);
  assert.equal(rows[0].key_id, null);
  assert.equal(rows[0].user_id, ADA.userId);
  const text = JSON.stringify(rows);
  assert.doesNotMatch(text, /tm_oat_|tm_ort_|tm_cs_/);
  const page = await listApiRequests(database.db, ADA.userId, {
    mode: 'live',
    window: 'today',
    limit: 50,
  });
  const mine = page.requests.find((row) => row.app?.id === app.clientId);
  assert.ok(mine);
  assert.equal(mine.key, null);
  assert.equal(mine.app.name, 'Example Books');
  // The grant was marked used: saved beside the log row, not before it.
  let lastUsedAt = null;
  for (let i = 0; i < 50 && !lastUsedAt; i++) {
    lastUsedAt = (
      await database.pool.query(
        'SELECT last_used_at FROM oauth_grants g JOIN oauth_apps a ON a.id = g.app_id WHERE a.client_id = $1',
        [app.clientId],
      )
    ).rows[0].last_used_at;
    if (!lastUsedAt) await new Promise((r) => setTimeout(r, 20));
  }
  assert.ok(lastUsedAt);
});

test("an app's calls have their own window: 60 a minute unreviewed, not the account's", async () => {
  const { statuses, refusal } = await withinOneMinute(async () => {
    const tokens = await tokensFor(await newApp({ reviewed: false }));
    return manyCalls(tokens.access_token, 61);
  });
  assert.deepEqual(statuses, { 200: 60, 429: 1 });
  await refused(refusal, 429, 'RATE_LIMITED');
  const key = await createApiKey(database.db, {
    userId: ADA.userId,
    name: 'Ada server',
    mode: 'live',
    kind: 'secret',
    scopes: ['pages:read'],
  });
  // Ada's own key still has her whole window.
  const mine = await fetch(`${stack.api}/v1/me`, {
    headers: { authorization: `Bearer ${key.key}` },
  });
  assert.equal(mine.status, 200);
  assert.equal(
    mine.headers.get('ratelimit-remaining'),
    String(Number(mine.headers.get('ratelimit-limit')) - 1),
  );
});

test("a token's test checkout carries its grant and only the app's return URLs", async () => {
  const app = await newApp();
  const tokens = await tokensFor(app, { mode: 'test' });
  const create = (body, idem) =>
    call('/v1/checkouts', tokens.access_token, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idem },
      body: JSON.stringify({
        page: ADA.handle,
        amount: '500000',
        currency: 'NGN',
        ...body,
      }),
    });
  await refused(
    await create({ return_url: 'https://elsewhere.example.com/' }, 'a1'),
    400,
    'RETURN_URL_NOT_ALLOWED',
  );
  const made = await create({ return_url: RETURN }, 'a2');
  assert.equal(made.status, 201);
  const replay = await create({ return_url: RETURN }, 'a2');
  assert.equal(replay.headers.get('idempotent-replayed'), 'true');
  const { rows } = await database.pool.query(
    'SELECT key_id, grant_id FROM dev_test_checkouts',
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].key_id, null);
  assert.ok(rows[0].grant_id);
});

// ---- Fix round 1 (review of #558) ----

const LOCAL_RETURN = 'http://localhost:3000/thanks';

async function liveCheckout(
  token,
  body,
  idem = randomBytes(8).toString('hex'),
) {
  return call('/v1/checkouts', token, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': idem },
    body: JSON.stringify({
      page: ADA.handle,
      amount: '500000',
      currency: 'NGN',
      ...body,
    }),
  });
}

test('M-1: a live checkout never returns to localhost, even when the app lists it; test mode may', async () => {
  await setSwitch(database.pool, 'live_payments', true);
  const app = await newApp({ returnUrls: [RETURN, LOCAL_RETURN] });
  const live = await tokensFor(app);
  await refused(
    await liveCheckout(live.access_token, { return_url: LOCAL_RETURN }),
    400,
    'RETURN_URL_NOT_ALLOWED',
  );
  assert.equal(
    (await liveCheckout(live.access_token, { return_url: RETURN })).status,
    201,
  );
  const test = await tokensFor(app, { mode: 'test' });
  assert.equal(
    (await liveCheckout(test.access_token, { return_url: LOCAL_RETURN }))
      .status,
    201,
  );
});

test("M-2: an app reads only its own grant's checkouts and their events, live and test", async () => {
  await setSwitch(database.pool, 'live_payments', true);
  const app = await newApp({
    scopes: ['pages:read', 'checkouts:write', 'events:read'],
  });
  const make = async (mode) => {
    const key = await createApiKey(database.db, {
      userId: ADA.userId,
      name: `Ada ${mode}`,
      mode,
      kind: 'secret',
      scopes: ['pages:read', 'checkouts:write'],
      returnUrls: [RETURN],
    });
    const tokens = await tokensFor(app, { mode });
    const byKey = (await (await liveCheckout(key.key, {})).json()).data;
    const byApp = (await (await liveCheckout(tokens.access_token, {})).json())
      .data;
    return { key, tokens, byKey, byApp };
  };
  let testTokens;
  for (const mode of ['live', 'test']) {
    const { key, tokens, byKey, byApp } = await make(mode);
    if (mode === 'test') testTokens = tokens;
    await refused(
      await call(`/v1/checkouts/${byKey.id}`, tokens.access_token),
      404,
      'NOT_FOUND',
    );
    assert.equal(
      (await call(`/v1/checkouts/${byApp.id}`, tokens.access_token)).status,
      200,
      mode,
    );
    // The key's owner still reads both.
    assert.equal(
      (await call(`/v1/checkouts/${byApp.id}`, key.key)).status,
      200,
      mode,
    );
  }
  // Events: both test checkouts expire; the app sees only its own one's event.
  await database.pool.query(
    `UPDATE dev_test_checkouts SET expires_at = now() - interval '1 second'`,
  );
  const { TestModeSweepService } =
    await import('../../apps/api/dist/public/test-mode-sweep.service.js');
  await stack.app.get(TestModeSweepService).run(new Date());
  const { rows } = await database.pool.query(
    'SELECT public_id, grant_id FROM dev_test_checkouts',
  );
  const mine = new Set(
    rows.filter((row) => row.grant_id).map((row) => row.public_id),
  );
  const events = (
    await (await call('/v1/events', testTokens.access_token)).json()
  ).data;
  assert.ok(events.length >= 1);
  for (const event of events)
    assert.ok(mine.has(event.data.object.id), event.id);
  assert.equal(
    rows.length - mine.size >= 1,
    true,
    "the key's own checkout exists and is left out",
  );
});

test('I-4: a paused app is refused on that account with APP_PAUSED before anything is made', async () => {
  await setSwitch(database.pool, 'live_payments', true);
  const app = await newApp();
  const tokens = await tokensFor(app);
  await database.pool.query(
    `UPDATE oauth_grants SET paused_until = now() + interval '24 hours' WHERE user_id = $1`,
    [ADA.userId],
  );
  await refused(await liveCheckout(tokens.access_token, {}), 403, 'APP_PAUSED');
  const { rows } = await database.pool.query(
    'SELECT count(*)::int AS n FROM api_checkouts WHERE grant_id IS NOT NULL',
  );
  assert.equal(rows[0].n, 0);
});

test('M-7: the public sweep deletes codes and tokens a day past expiry, nothing in Redis', async () => {
  const app = await newApp();
  const old = await allowed(app);
  await exchange(app, old);
  const unused = await allowed(app);
  await database.pool.query(
    `UPDATE oauth_codes SET expires_at = now() - interval '2 days'`,
  );
  await database.pool.query(
    `UPDATE oauth_tokens SET expires_at = now() - interval '2 days'`,
  );
  const fresh = await allowed(app);
  const { TestModeSweepService } =
    await import('../../apps/api/dist/public/test-mode-sweep.service.js');
  const sweep = stack.app.get(TestModeSweepService);
  // Retention runs on the first sweep of a process and every tenth after; reach the next one.
  for (let i = 0; i < 10; i++) await sweep.run(new Date());
  const codes = await database.pool.query('SELECT code_hash FROM oauth_codes');
  assert.equal(codes.rows.length, 1);
  assert.equal(
    codes.rows[0].code_hash.toString('hex'),
    createHash('sha256').update(fresh.code).digest('hex'),
  );
  assert.ok(unused);
  const tokens = await database.pool.query(
    'SELECT count(*)::int AS n FROM oauth_tokens',
  );
  assert.equal(tokens.rows[0].n, 0);
  assert.deepEqual(await redis.keys('*oauth*purge*'), []);
});

test('M-12: a reviewed app has 600 calls a minute on an account, then 429', async () => {
  const { limit, statuses, refusal } = await withinOneMinute(async () => {
    const tokens = await tokensFor(await newApp());
    const first = await call('/v1/me', tokens.access_token);
    assert.equal(first.status, 200);
    return {
      limit: first.headers.get('ratelimit-limit'),
      ...(await manyCalls(tokens.access_token, 600)),
    };
  });
  assert.equal(limit, '600');
  assert.deepEqual(statuses, { 200: 599, 429: 1 });
  await refused(refusal, 429, 'RATE_LIMITED');
});
