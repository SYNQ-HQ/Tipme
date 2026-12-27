import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  createOAuthApp,
  DEMO_PROFILES,
  myTipDetail,
  findApiCheckout,
  findAppByClientId,
  issueCode,
  mailSealing,
  seedDemoProfiles,
  startGrant,
} from '../../packages/database/dist/index.js';
import {
  revokeAllApiKeys,
  setSwitch,
  truncateOAuthApps,
  startPublicStack,
  startStack,
  WEB,
} from './helpers.mjs';

// Public API step 9 (plan Task 4): an app's fee on a checkout. Asked at creation (refused above the
// app's setting, the person's allowed fee or the cap; unavailable without a grant, the switch, a cap
// or a recipient TipMe collects for), shown on TipMe's hosted page before Pay, and charged on top of
// the tip. A test-only cap (1234 bps) is stored; no number here is a real cap. Made-up apps and the
// demo pages only; the pretend partner answers, no payment partner is called.

const [ADA, TOBI] = DEMO_PROFILES;
const REDIRECT = 'https://books.example.com/oauth/tipme';
const RETURN = 'https://books.example.com/thanks';
const sealing = mailSealing(Buffer.alloc(32, 7));

let database;
let pub;
let app;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  pub = await startPublicStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, API_PUBLIC_ORIGIN: 'https://api.example.test' },
  });
  app = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_QUOTES_PER_MIN: '1000',
      RATE_LIMIT_INTENTS_PER_MIN: '1000',
    },
  });
});
after(async () => {
  await pub.stop();
  await app.stop();
  await database.close();
});
beforeEach(async () => {
  await revokeAllApiKeys(database.pool);
  await truncateOAuthApps(database.pool);
  await database.pool.query('DELETE FROM app_fee_cap_settings');
  await database.pool.query('DELETE FROM developer_limits');
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     SELECT plan, 'oauth_apps', 20, 'Test' FROM unnest(ARRAY['free', 'pro', 'business_pro']) AS plan`,
  );
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`,
    [ADA.id],
  );
  // I-3 (owner, 21 Dec 2026, option 1): Tobi owns the app; only an owner on You collect charges a fee.
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`,
    [TOBI.id],
  );
  for (const key of [
    'developer_api',
    'developer_test_mode',
    'oauth_apps',
    'live_payments',
    'developer_app_fees',
  ])
    await setSwitch(database.pool, key, true);
});

const cap = (bps = 1234, payer = 'app') =>
  database.pool.query(
    `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
     VALUES ($1, $2, $3, clock_timestamp() - interval '1 second', 'Test-only cap.')`,
    [randomUUID(), bps, payer],
  );

/** Tobi's reviewed app with a 5% fee; Ada connects it allowing 5% (Task 7 stores that at Allow). */
async function connected({ mode = 'live', allowedBps = 500 } = {}) {
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: TOBI.userId,
    input: {
      name: 'Example Books',
      logoUploadId: null,
      kind: 'server',
      website: 'https://books.example.com',
      privacyUrl: 'https://books.example.com/privacy',
      redirectUris: [REDIRECT],
      returnUrls: [RETURN],
      scopes: ['pages:read', 'tips:read', 'checkouts:write'],
      webhookUrlTest: null,
      webhookUrlLive: null,
      description: '',
    },
  });
  await database.pool.query(
    `UPDATE oauth_apps SET review_state = 'reviewed', reviewed_at = now(),
       fee_kind = 'percent', fee_bps = 500 WHERE client_id = $1`,
    [made.app.clientId],
  );
  const record = await findAppByClientId(database.db, made.app.clientId);
  const grant = await startGrant(database.db, {
    app: record,
    userId: ADA.userId,
    mode,
    scopes: record.scopes,
  });
  await database.pool.query(
    `UPDATE oauth_grants SET allowed_fee_kind = $2, allowed_fee_bps = $3 WHERE id = $1`,
    [
      grant.uuid,
      allowedBps === null ? 'none' : 'percent',
      allowedBps === null ? null : allowedBps,
    ],
  );
  const verifier = randomBytes(32).toString('base64url');
  const code = await issueCode(database.db, {
    grantUuid: grant.uuid,
    redirectUri: REDIRECT,
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    scopes: record.scopes,
  });
  const response = await fetch(`${pub.api}/oauth/token`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: `Basic ${Buffer.from(`${made.app.clientId}:${made.clientSecret}`).toString('base64')}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    }).toString(),
  });
  assert.equal(response.status, 200);
  return { token: (await response.json()).access_token, grant, record };
}

const create = (token, body = {}) =>
  fetch(`${pub.api}/v1/checkouts`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'idempotency-key': randomBytes(8).toString('hex'),
    },
    body: JSON.stringify({
      page: ADA.handle,
      amount: '500000',
      currency: 'NGN',
      ...body,
    }),
  });
const readCheckout = (token, id) =>
  fetch(`${pub.api}/v1/checkouts/${id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
async function refused(response, status, code) {
  assert.equal(response.status, status, code);
  assert.equal((await response.json()).error.code, code);
}
const PERCENT = (bps) => ({ app_fee: { kind: 'percent', bps } });

const hosted = (id) =>
  fetch(`${app.api}/v1/hosted-checkouts/${id}`, { headers: { origin: WEB } });
const pay = (id, body) =>
  fetch(`${app.api}/v1/hosted-checkouts/${id}/pay`, {
    method: 'POST',
    headers: {
      origin: WEB,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const pretend = (checkoutUrl, outcome) =>
  fetch(
    `${app.api}/v1/mock-provider/checkout/${checkoutUrl.split('/mock-checkout/')[1]}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome }),
    },
  );
async function statusOf(publicId, wanted) {
  for (let i = 0; i < 50; i++) {
    const record = await findApiCheckout(database.db, publicId);
    if (record.status === wanted) return record;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return findApiCheckout(database.db, publicId);
}

test('asked at creation: unavailable while the switch is off, with no cap, or to a direct recipient', async () => {
  const { token } = await connected();
  await setSwitch(database.pool, 'developer_app_fees', false);
  await cap();
  await refused(await create(token, PERCENT(300)), 422, 'APP_FEE_UNAVAILABLE');
  await setSwitch(database.pool, 'developer_app_fees', true);
  await database.pool.query('DELETE FROM app_fee_cap_settings');
  await refused(await create(token, PERCENT(300)), 422, 'APP_FEE_UNAVAILABLE');
  await cap();
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`,
    [ADA.id],
  );
  await refused(await create(token, PERCENT(300)), 422, 'APP_FEE_UNAVAILABLE');
  // Without app_fee the same checkout is made, exactly as before.
  assert.equal((await create(token)).status, 201);
});

test('asked at creation: above the person’s allowed fee is refused; at or below it is stored', async () => {
  const { token } = await connected({ allowedBps: 400 });
  await cap();
  await refused(await create(token, PERCENT(450)), 422, 'APP_FEE_TOO_HIGH');
  await refused(
    await create(token, { app_fee: { kind: 'fixed', amount: '30000' } }),
    422,
    'APP_FEE_TOO_HIGH',
  );
  const made = await create(token, PERCENT(300));
  assert.equal(made.status, 201);
  const { data } = await made.json();
  // Priced only at Pay: nothing yet.
  assert.equal(data.app_fee, null);
  const [row] = (
    await database.pool.query(
      `SELECT app_fee_kind, app_fee_bps FROM api_checkouts WHERE public_id = $1`,
      [data.id],
    )
  ).rows;
  assert.deepEqual(row, { app_fee_kind: 'percent', app_fee_bps: 300 });
});

test('a person who allowed no fee: unavailable', async () => {
  const { token } = await connected({ allowedBps: null });
  await cap();
  await refused(await create(token, PERCENT(100)), 422, 'APP_FEE_UNAVAILABLE');
});

test('an API key can’t ask for an app fee, live or test', async () => {
  await cap();
  for (const mode of ['live', 'test']) {
    const { key } = await createApiKey(database.db, {
      userId: ADA.userId,
      name: `Shop ${mode}`,
      mode,
      kind: 'secret',
      scopes: ['checkouts:write'],
      returnUrls: [RETURN],
    });
    await refused(await create(key, PERCENT(100)), 422, 'APP_FEE_UNAVAILABLE');
  }
});

test('F5 (round 4): a test checkout carries the app fee as test money; the pretend page shows it; the test tip reads it', async () => {
  await cap();
  const { token } = await connected({ mode: 'test' });
  // Above the allowed 5% is refused, as live.
  await refused(await create(token, PERCENT(600)), 422, 'APP_FEE_TOO_HIGH');
  const made = await create(token, PERCENT(300));
  assert.equal(made.status, 201);
  const checkout = (await made.json()).data;
  assert.equal(checkout.mode, 'test');
  assert.deepEqual(checkout.app_fee, { amount: '15000', currency: 'NGN' });
  const page = await fetch(`${app.api}/v1/test-checkouts/${checkout.id}`, {
    headers: { origin: WEB },
  });
  const view = (await page.json()).data;
  assert.deepEqual(view.appFee, {
    appName: 'Example Books',
    feeMinor: '15000',
    totalMinor: '515000',
  });
  const paid = await fetch(`${app.api}/v1/test-checkouts/${checkout.id}`, {
    method: 'POST',
    headers: { origin: WEB, 'content-type': 'application/json' },
    body: JSON.stringify({ outcome: 'pay' }),
  });
  assert.equal(paid.status, 200);
  const read = (await (await readCheckout(token, checkout.id)).json()).data;
  const tip = await fetch(`${pub.api}/v1/tips/${read.tip}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const tipData = (await tip.json()).data;
  assert.deepEqual(tipData.app_fee, { amount: '15000', currency: 'NGN' });
  // The tip itself is priced as before: the fee is on top, never from net.
  assert.equal(tipData.amount, '500000');
  // No fee asked: the app's setting (5%), cut to what Ada allowed.
  const plain = (await (await create(token)).json()).data;
  assert.deepEqual(plain.app_fee, { amount: '25000', currency: 'NGN' });
  // A key's test checkout is unchanged (no app_fee field).
  const { key } = await createApiKey(database.db, {
    userId: ADA.userId,
    name: 'Shop test',
    mode: 'test',
    kind: 'secret',
    scopes: ['checkouts:write'],
    returnUrls: [RETURN],
  });
  const keyMade = (await (await create(key)).json()).data;
  assert.equal('app_fee' in keyMade, false);
});

test('the hosted page shows the fee and total; Pay charges tip + fee; the paid checkout reads it', async () => {
  const { token } = await connected();
  await cap();
  const made = await (await create(token, PERCENT(300))).json();
  const view = (await (await hosted(made.data.id)).json()).data;
  assert.equal(view.amountMinor, '500000');
  assert.deepEqual(view.appFee, {
    appName: 'Example Books',
    feeMinor: '15000',
    totalMinor: '515000',
  });
  const response = await pay(made.data.id, { appFeeMinor: '15000' });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  const [quote] = (
    await database.pool.query(
      `SELECT q.tip_minor, q.app_fee_minor, q.payer_total_minor
         FROM tips t JOIN payment_intents i ON i.id = t.intent_id
         JOIN tip_quotes q ON q.id = i.quote_id WHERE t.id = $1`,
      [data.tipId],
    )
  ).rows;
  assert.deepEqual(quote, {
    tip_minor: '500000',
    app_fee_minor: '15000',
    payer_total_minor: '515000',
  });
  // While paying, the page keeps the quote's fee.
  assert.equal(
    (await (await hosted(made.data.id)).json()).data.appFee.feeMinor,
    '15000',
  );
  assert.ok((await pretend(data.checkoutUrl, 'succeed')).ok);
  assert.equal((await statusOf(made.data.id, 'paid')).status, 'paid');
  const read = (await (await readCheckout(token, made.data.id)).json()).data;
  assert.deepEqual(read.app_fee, { amount: '15000', currency: 'NGN' });
  assert.equal(read.amount, '500000');
  // The tip read carries the app's fee too; the recipient's numbers are the tip's alone.
  const tipRead = (
    await (
      await fetch(`${pub.api}/v1/tips/${read.tip}`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).json()
  ).data;
  assert.equal(tipRead.source, 'app');
  assert.deepEqual(tipRead.app_fee, { amount: '15000', currency: 'NGN' });
  assert.equal(tipRead.amount, '500000');
  assert.equal(
    BigInt(tipRead.fee) + BigInt(tipRead.business_share) + BigInt(tipRead.net),
    500000n,
  );
  // The receipt shows the tip, the app's fee and what the supporter paid (board F6).
  const receipt = (
    await (
      await fetch(`${app.api}/v1/tips/${data.tipId}/status`, {
        headers: { authorization: `Bearer ${data.statusToken}` },
      })
    ).json()
  ).data;
  assert.equal(receipt.amountMinor, '500000');
  assert.deepEqual(receipt.appFee, {
    appName: 'Example Books',
    feeMinor: '15000',
    paidMinor: '515000',
  });
  // What TipMe keeps of a refund is its own fee on the tip, never the app's.
  const payPage = (
    await (
      await fetch(`${app.api}/v1/tips/${data.tipId}/payment`, {
        headers: { authorization: `Bearer ${data.statusToken}` },
      })
    ).json()
  ).data;
  assert.equal(payPage.appFee.feeMinor, '15000');
  assert.equal(payPage.refundFeeMinor, tipRead.fee);
  // The recipient's tip sheet (F7): Came through the app, its fee on top; what Ada keeps is unchanged.
  const detail = await myTipDetail(database.db, ADA.id, data.tipId);
  assert.deepEqual(detail.app, {
    name: 'Example Books',
    feeMinor: '15000',
    reversal: null,
  });
  assert.equal(detail.grossMinor, '500000');
});

test('no asked fee: the app’s setting cut to the allowed fee; none for a direct recipient', async () => {
  const { token } = await connected({ allowedBps: 400 });
  await cap();
  const made = await (await create(token)).json();
  assert.equal(
    (await (await hosted(made.data.id)).json()).data.appFee.feeMinor,
    '20000',
  );
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`,
    [ADA.id],
  );
  const direct = await (await create(token)).json();
  assert.equal((await (await hosted(direct.data.id)).json()).data.appFee, null);
  const response = await pay(direct.data.id);
  assert.equal(response.status, 201);
  const { data } = await response.json();
  const [quote] = (
    await database.pool.query(
      `SELECT q.app_fee_minor, q.payer_total_minor
         FROM tips t JOIN payment_intents i ON i.id = t.intent_id
         JOIN tip_quotes q ON q.id = i.quote_id WHERE t.id = $1`,
      [data.tipId],
    )
  ).rows;
  assert.deepEqual(quote, { app_fee_minor: '0', payer_total_minor: '500000' });
});

test('I-2: Pay charges only the fee the page showed; a fee raised since is refused for the page to read again', async () => {
  const { token } = await connected({ allowedBps: 500 });
  await cap();
  await database.pool.query(`UPDATE oauth_apps SET fee_bps = 200`);
  const made = await (await create(token)).json();
  const shown = (await (await hosted(made.data.id)).json()).data.appFee;
  assert.equal(shown.feeMinor, '10000');
  // The owner raises the setting back to 5%, within what Ada allowed, so it applies at once.
  await database.pool.query(`UPDATE oauth_apps SET fee_bps = 500`);
  await refused(
    await pay(made.data.id, { appFeeMinor: shown.feeMinor }),
    409,
    'APP_FEE_CHANGED',
  );
  // No fee sent: a fee the supporter may not have seen is never charged.
  await refused(await pay(made.data.id), 409, 'APP_FEE_CHANGED');
  // The page reads again and shows ₦250; Pay with that charges it.
  const again = (await (await hosted(made.data.id)).json()).data.appFee;
  assert.equal(again.feeMinor, '25000');
  const response = await pay(made.data.id, { appFeeMinor: again.feeMinor });
  assert.equal(response.status, 201);
});

test('I-3 (round 6): an owner who left You collect: no fee on the page, Pay of a shown fee reads again, an asked fee refused', async () => {
  const { token } = await connected({ allowedBps: 500 });
  await cap();
  const made = await (await create(token)).json();
  const shown = (await (await hosted(made.data.id)).json()).data.appFee;
  assert.equal(shown.feeMinor, '25000');
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'direct' WHERE id = $1`,
    [TOBI.id],
  );
  // The page showed a fee whose owner can't be paid now: nothing charged, the page reads again.
  await refused(
    await pay(made.data.id, { appFeeMinor: shown.feeMinor }),
    409,
    'APP_FEE_CHANGED',
  );
  assert.equal((await (await hosted(made.data.id)).json()).data.appFee, null);
  // With none shown, the tip goes ahead with no app fee.
  const response = await pay(made.data.id, { appFeeMinor: '0' });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  const [quote] = (
    await database.pool.query(
      `SELECT q.app_fee_minor, q.payer_total_minor
         FROM tips t JOIN payment_intents i ON i.id = t.intent_id
         JOIN tip_quotes q ON q.id = i.quote_id WHERE t.id = $1`,
      [data.tipId],
    )
  ).rows;
  assert.deepEqual(quote, { app_fee_minor: '0', payer_total_minor: '500000' });
  // A checkout asking for a fee now is refused at creation.
  await refused(
    await create(token, { app_fee: { kind: 'percent', bps: 300 } }),
    422,
    'APP_FEE_UNAVAILABLE',
  );
});
