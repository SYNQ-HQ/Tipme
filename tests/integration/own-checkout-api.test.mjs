import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import {
  apiCheckoutPage,
  createApiCheckout,
  createApiKey,
  DEMO_PROFILES,
  expireStaleTips,
  findApiCheckout,
  findApiKeyByHash,
  hashApiKey,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { setSwitch, STATUS_TOKEN_SECRET, startStack, WEB } from './helpers.mjs';

/*
 * TipMe's own payment page over HTTP (spec 2026-12-22-own-checkout-design), on the pretend partner:
 * who may read or open a payment, what the answers carry, and a whole payment. No partner is called.
 */

const TOBI = DEMO_PROFILES.find((profile) => profile.handle === 'tobi');
const RETURN = 'https://shop.example.com/done';

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_QUOTES_PER_MIN: '1000',
      RATE_LIMIT_INTENTS_PER_MIN: '1000',
    },
  });
});
after(async () => {
  await stack.stop();
  await database.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'you_collect', true);
  await setSwitch(database.pool, 'own_checkout', true);
  await setSwitch(database.pool, 'live_payments', true);
  await setSwitch(database.pool, 'developer_api', true);
});

const post = (path, body, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    method: 'POST',
    headers: { origin: WEB, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
async function newTip() {
  // One address may hold two unfinished collected tips; these tests need more.
  await database.pool.query('UPDATE payment_intents SET address_key = NULL');
  const quoted = await post('/v1/tip-quotes', {
    handle: 'tobi',
    amountMinor: '200000',
    currency: 'NGN',
  });
  assert.equal(quoted.status, 201, await quoted.clone().text());
  const { quoteId } = (await quoted.json()).data;
  const made = await post(
    '/v1/tip-intents',
    { quoteId, payerDisplayLabel: 'Bola', message: 'A private note' },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(made.status, 201, await made.clone().text());
  return (await made.json()).data;
}
const bearer = (token) => (token ? { authorization: `Bearer ${token}` } : {});
const read = (tipId, token) =>
  fetch(`${stack.api}/v1/tips/${tipId}/payment`, {
    headers: { origin: WEB, ...bearer(token) },
  });
const open = (tipId, token, body = { ui: 'embedded' }) =>
  post(`/v1/tips/${tipId}/payment`, body, bearer(token));
const referenceOf = async (tipId) =>
  (
    await database.pool.query(
      `SELECT a.provider_reference AS reference FROM payment_attempts a
         JOIN tips t ON t.intent_id = a.intent_id WHERE t.id = $1`,
      [tipId],
    )
  ).rows[0].reference;
async function until(work, wanted) {
  let last;
  for (let i = 0; i < 100; i++) {
    last = await work();
    if (last === wanted) return last;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return last;
}

test('a missing or wrong token, a bad id and an unknown tip are one 404, for reading and opening', async () => {
  const tip = await newTip();
  const other = await newTip();
  const unknown = randomUUID();
  const bodies = new Set();
  for (const [tipId, token] of [
    [tip.tipId, undefined],
    [tip.tipId, 'wrong'],
    [tip.tipId, other.statusToken],
    ['not-an-id', tip.statusToken],
    [unknown, tip.statusToken],
  ])
    for (const response of [
      await read(tipId, token),
      await open(tipId, token),
      // Refused before its body is looked at.
      await open(tipId, token, { ui: 'nonsense' }),
    ]) {
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const { error } = await response.json();
      bodies.add(`${error.code}|${error.message}`);
    }
  // A rightly signed token for a tip that does not exist reads the same.
  const signed = createHmac('sha256', STATUS_TOKEN_SECRET)
    .update(unknown)
    .digest('base64url');
  for (const response of [
    await read(unknown, signed),
    await open(unknown, signed),
  ]) {
    assert.equal(response.status, 404);
    const { error } = await response.json();
    bodies.add(`${error.code}|${error.message}`);
  }
  assert.equal(bodies.size, 1);
  assert.equal(await referenceOf(tip.tipId), null);
});

test('a body that is not one of the two pages is refused, and opens nothing', async () => {
  const tip = await newTip();
  for (const body of [{}, { ui: 'other' }, { ui: 'embedded', amount: 1 }])
    assert.equal(
      (await open(tip.tipId, tip.statusToken, body)).status,
      400,
      JSON.stringify(body),
    );
  assert.equal(await referenceOf(tip.tipId), null);
});

test('a whole payment on TipMe’s page: read, open, pay, paid; the secret is in one answer only', async () => {
  const tip = await newTip();
  assert.equal(tip.checkoutUrl, `${WEB}/pay/${tip.tipId}`);

  const before = await read(tip.tipId, tip.statusToken);
  assert.equal(before.status, 200, await before.clone().text());
  assert.equal(before.headers.get('cache-control'), 'private, no-store');
  const view = (await before.json()).data;
  assert.equal(view.state, 'waiting');
  assert.equal(view.recipient.handle, 'tobi');
  assert.equal(view.amountMinor, '200000');
  assert.equal(view.supporterLabel, 'Bola');
  assert.ok(view.methods.includes('bank_transfer'));
  assert.deepEqual(view.payment, { open: false, ui: null, expiresAt: null });
  assert.equal(view.scriptUrl, '/v1/mock-provider/browser/script.js');
  assert.ok(Math.abs(Date.parse(view.now) - Date.now()) < 60_000);
  assert.equal('returnUrl' in view, false);
  assert.equal(await referenceOf(tip.tipId), null);

  const opened = await open(tip.tipId, tip.statusToken);
  assert.equal(opened.status, 200, await opened.clone().text());
  assert.equal(opened.headers.get('cache-control'), 'private, no-store');
  const payment = (await opened.json()).data;
  assert.equal(payment.ui, 'embedded');
  assert.match(payment.clientSecret, /^mock_secret_/);
  // Again, and asking for the other page: the one payment.
  for (const ui of ['embedded', 'hosted'])
    assert.deepEqual(
      (await (await open(tip.tipId, tip.statusToken, { ui })).json()).data,
      payment,
    );
  const during = await (await read(tip.tipId, tip.statusToken)).text();
  assert.deepEqual(JSON.parse(during).data.payment, {
    open: true,
    ui: 'embedded',
    expiresAt: payment.expiresAt,
  });
  assert.equal(during.includes(payment.clientSecret), false);
  assert.equal(during.includes('A private note'), false);

  const reference = await referenceOf(tip.tipId);
  const paid = await post(
    `/v1/mock-provider/checkout/${encodeURIComponent(reference)}`,
    { outcome: 'succeed' },
  );
  assert.ok(paid.ok, await paid.clone().text());
  assert.equal(
    await until(
      async () =>
        (await (await read(tip.tipId, tip.statusToken)).json()).data.state,
      'paid',
    ),
    'paid',
  );
  const done = (await (await read(tip.tipId, tip.statusToken)).json()).data;
  assert.equal(done.payment.open, false);
  const late = await open(tip.tipId, tip.statusToken);
  assert.equal(late.status, 409);
  assert.equal((await late.json()).error.code, 'TIP_NOT_PAYABLE');
  assert.equal(
    JSON.stringify(stack.logs).includes(payment.clientSecret),
    false,
  );
});

test('one tip is asked about at most 30 times a minute; another tip is not held up', async () => {
  const tip = await newTip();
  const other = await newTip();
  let allowed = 0;
  let refused;
  // Two windows' worth, in case a minute turns over in between.
  while (allowed <= 60) {
    const response = await read(tip.tipId, tip.statusToken);
    if (response.status === 429) {
      refused = response;
      break;
    }
    assert.equal(response.status, 200);
    allowed += 1;
  }
  assert.ok(refused, 'never refused');
  assert.ok(allowed >= 30);
  assert.equal((await refused.json()).error.code, 'RATE_LIMITED');
  assert.ok(Number(refused.headers.get('retry-after')) >= 1);
  assert.equal((await read(other.tipId, other.statusToken)).status, 200);
});

test('what TipMe keeps of a refund: its whole fee on that tip, and nothing said when there is none', async () => {
  const kept = async () => {
    const tip = await newTip();
    return (await (await read(tip.tipId, tip.statusToken)).json()).data
      .refundFeeMinor;
  };
  const plan = (value) =>
    database.pool.query('UPDATE profiles SET plan = $2 WHERE id = $1', [
      TOBI.id,
      value,
    ]);
  const { rows } = await database.pool.query(
    'SELECT plan FROM profiles WHERE id = $1',
    [TOBI.id],
  );
  try {
    await plan('free');
    assert.equal(await kept(), '10000');
    await plan('pro');
    assert.equal(await kept(), '6000');
    // One tip staff gave free of our fee: all of it goes back, so the page has nothing to say.
    await database.pool.query(
      `INSERT INTO fee_free_credits (profile_id, remaining) VALUES ($1, 1)
         ON CONFLICT (profile_id) DO UPDATE SET remaining = 1`,
      [TOBI.id],
    );
    assert.equal(await kept(), undefined);
  } finally {
    await database.pool.query(
      'DELETE FROM fee_free_credits WHERE profile_id = $1',
      [TOBI.id],
    );
    await plan(rows[0].plan);
  }
});

test('the tip page says our fee only when the tip is not paid on TipMe’s page, and a fee is taken', async () => {
  const bps = async () => {
    const page = await fetch(`${stack.api}/v1/profiles/tobi`);
    assert.equal(page.status, 200);
    return (await page.json()).data.refundFeeBps;
  };
  const set = (column, value) =>
    database.pool.query(`UPDATE profiles SET ${column} = $2 WHERE id = $1`, [
      TOBI.id,
      value,
    ]);
  const { rows } = await database.pool.query(
    'SELECT plan, custom_fee_bps FROM profiles WHERE id = $1',
    [TOBI.id],
  );
  try {
    await set('plan', 'free');
    assert.equal(await bps(), undefined);
    await setSwitch(database.pool, 'own_checkout', false);
    assert.equal(await until(bps, 500), 500);
    await set('plan', 'pro');
    assert.equal(await bps(), 300);
    await set('custom_fee_bps', 250);
    assert.equal(await bps(), 250);
    await set('custom_fee_bps', 0);
    assert.equal(await bps(), undefined);
    await set('custom_fee_bps', null);
    const { rows: held } = await database.pool.query(
      `SELECT count(*)::int AS n FROM tip_quotes
         WHERE profile_id = $1 AND waived_platform_fee_minor > 0`,
      [TOBI.id],
    );
    // A tip free of our fee is spoken for by a quote still open; the next one says no fee.
    for (const [spare, fee] of [
      [0, 300],
      [1, undefined],
    ]) {
      await database.pool.query(
        `INSERT INTO fee_free_credits (profile_id, remaining) VALUES ($1, $2)
           ON CONFLICT (profile_id) DO UPDATE SET remaining = $2`,
        [TOBI.id, held[0].n + spare],
      );
      assert.equal(await bps(), fee);
    }
  } finally {
    await database.pool.query(
      'DELETE FROM fee_free_credits WHERE profile_id = $1',
      [TOBI.id],
    );
    await set('plan', rows[0].plan);
    await set('custom_fee_bps', rows[0].custom_fee_bps);
  }
});

test('a developer’s checkout: Pay goes to TipMe’s page, stays paying, and an unopened one fails', async () => {
  const { key } = await createApiKey(database.db, {
    userId: TOBI.userId,
    name: 'Shop',
    mode: 'live',
    kind: 'secret',
    scopes: ['checkouts:write'],
    returnUrls: [RETURN],
  });
  const page = await apiCheckoutPage(database.db, TOBI.userId, 'tobi');
  const { publicId } = await createApiCheckout(database.db, {
    userId: TOBI.userId,
    keyUuid: (await findApiKeyByHash(database.db, hashApiKey(key))).uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: 'Bola',
    message: null,
    returnUrl: RETURN,
    metadata: {},
    now: new Date(),
  });
  const pay = () => post(`/v1/hosted-checkouts/${publicId}/pay`, {});
  // Which words the hosted checkout uses: whether Pay leads to TipMe's own page.
  const ownPage = async () =>
    (await (await fetch(`${stack.api}/v1/hosted-checkouts/${publicId}`)).json())
      .data.ownPage;
  assert.equal(await ownPage(), true);
  await setSwitch(database.pool, 'own_checkout', false);
  assert.equal(await until(ownPage, undefined), undefined);
  await setSwitch(database.pool, 'own_checkout', true);
  assert.equal(await until(ownPage, true), true);
  const first = await pay();
  assert.equal(first.status, 201, await first.clone().text());
  const tip = (await first.json()).data;
  assert.equal(tip.checkoutUrl, `${WEB}/pay/${tip.tipId}`);
  assert.deepEqual((await (await pay()).json()).data, tip);
  assert.equal((await findApiCheckout(database.db, publicId)).status, 'paying');
  const view = (await (await read(tip.tipId, tip.statusToken)).json()).data;
  assert.equal(view.returnHost, 'shop.example.com');
  assert.equal(view.returnUrl, `${RETURN}?checkout_id=${publicId}`);

  // Never opened: the expiry job cancels it, asking the partner nothing it cannot answer.
  const result = await expireStaleTips({
    db: database.db,
    provider: {
      name: 'bachs',
      environment: 'sandbox',
      capabilities: { lookupByOperationReference: false },
      findPayment: () => Promise.reject(new Error('asked')),
      verifyTransaction: () => Promise.reject(new Error('asked')),
    },
    now: new Date(Date.now() + 60 * 60_000),
  });
  assert.ok(result.expiredTipIds.includes(tip.tipId));
  assert.equal((await findApiCheckout(database.db, publicId)).status, 'failed');
  const gone = await open(tip.tipId, tip.statusToken);
  assert.equal(gone.status, 409);
});
