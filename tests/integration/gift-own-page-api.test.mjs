import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { giftTokenOf } from '../../apps/api/dist/giving/gift-token.js';
import {
  DEMO_PROFILES,
  organisationHeld,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  seedOrganisation,
  seedOrganisationBank,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import { setSwitch, STATUS_TOKEN_SECRET, startStack, WEB } from './helpers.mjs';

/*
 * Paying a gift on TipMe's own page over HTTP (owner, 28 Dec 2026), on the pretend partner: who may
 * read or open a gift's payment, what the answers carry, and whole payments through the pretend
 * partner's browser script. No partner is called. The rules of opening one payment are in
 * packages/database/test/integration/giving-gift-payment.test.mjs.
 */

const [ADA, TOBI] = DEMO_PROFILES;
const EMAIL = 'giver.example@example.com';

let database;
let stack;
let org;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, GIVING: 'on', GIVING_COLLECT: 'on' },
  });
  org = await seedOrganisation(database.pool, {
    ownerId: ADA.userId,
    slug: 'grace',
    route: 'collect',
  });
  await seedOrganisationBank(database.pool, org.organisationId);
  await seedOrganisation(database.pool, {
    ownerId: TOBI.userId,
    slug: 'own-account',
    route: 'direct',
  });
});
after(async () => {
  await stack.stop();
  await database.close();
});
beforeEach(async () => {
  for (const key of ['giving', 'own_checkout_gifts', 'live_payments'])
    await setSwitch(database.pool, key, true);
  // Tips have their own switch: gifts never read it.
  await setSwitch(database.pool, 'own_checkout', false);
});

const post = (path, body, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    method: 'POST',
    headers: { origin: WEB, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const give = (extra = {}) =>
  post(
    '/v1/gifts',
    {
      organisation: 'grace',
      category: 'offering',
      amountMinor: '600000',
      totalMinor: '600000',
      shareContact: false,
      source: 'link',
      idempotencyKey: randomUUID(),
      ...extra,
    },
    { 'x-tipme-device': `device-${randomUUID()}` },
  );
async function newGift(extra) {
  const made = await give(extra);
  assert.equal(made.status, 201, await made.clone().text());
  return (await made.json()).data;
}
const bearer = (token) => (token ? { authorization: `Bearer ${token}` } : {});
const read = (giftId, token) =>
  fetch(`${stack.api}/v1/gifts/${giftId}/payment`, {
    headers: { origin: WEB, ...bearer(token) },
  });
const open = (giftId, token, body = { ui: 'embedded' }) =>
  post(`/v1/gifts/${giftId}/payment`, body, bearer(token));
const viewOf = async (gift) =>
  (await (await read(gift.giftId, gift.receiptToken)).json()).data;
/** The receipt, which the page asks while it waits: a payment is only read 30 times a minute. */
const statusOf = async (gift) =>
  (
    await (
      await fetch(`${stack.api}/v1/gifts/${gift.giftId}/receipt`, {
        headers: bearer(gift.receiptToken),
      })
    ).json()
  ).data.status;
const openedOf = async (gift, ui) => {
  const answer = await open(gift.giftId, gift.receiptToken, { ui });
  assert.equal(answer.status, 200, await answer.clone().text());
  return (await answer.json()).data;
};
const codeOf = async (response, status) => {
  const { error } = await response.json();
  assert.equal(response.status, status, error.code);
  return error.code;
};
const rowOf = async (giftId) =>
  (
    await database.pool.query('SELECT * FROM giving_gifts WHERE id = $1', [
      giftId,
    ])
  ).rows[0];
async function until(work, wanted, tries = 100) {
  let last;
  for (let i = 0; i < tries; i++) {
    last = await work();
    if (last === wanted) return last;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return last;
}
/** The pretend partner's script, as the page would call it. */
const partner = async (path, body) => {
  const response = await post(`/v1/mock-provider/browser/${path}`, body);
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).data;
};

test('a missing or wrong token, a bad id and an unknown gift are one 404, for reading and opening', async () => {
  const gift = await newGift();
  const other = await newGift();
  const unknown = randomUUID();
  const bodies = new Set();
  for (const [giftId, token] of [
    [gift.giftId, undefined],
    [gift.giftId, 'wrong'],
    [gift.giftId, other.receiptToken],
    ['not-an-id', gift.receiptToken],
    [unknown, gift.receiptToken],
    // A rightly signed token for a gift that does not exist.
    [unknown, giftTokenOf(STATUS_TOKEN_SECRET, unknown)],
  ])
    for (const response of [
      await read(giftId, token),
      await open(giftId, token),
      // Refused before its body is looked at.
      ...(token === giftTokenOf(STATUS_TOKEN_SECRET, unknown)
        ? []
        : [await open(giftId, token, { ui: 'nonsense' })]),
    ]) {
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const { error } = await response.json();
      bodies.add(`${error.code}|${error.message}`);
    }
  assert.equal(bodies.size, 1);
  assert.equal((await rowOf(gift.giftId)).provider_reference, null);
});

test('the giving page says its gifts are paid here, only while they are', async () => {
  const pageOf = async (slug) =>
    (await (await fetch(`${stack.api}/v1/give/${slug}`)).json()).data
      .organisation;
  assert.equal((await pageOf('grace')).ownPage, true);
  assert.equal('ownPage' in (await pageOf('own-account')), false);
  await setSwitch(database.pool, 'own_checkout_gifts', false);
  assert.equal('ownPage' in (await pageOf('grace')), false);
});

test('a body that is not one of the two pages is refused, and opens nothing', async () => {
  const gift = await newGift();
  for (const body of [{}, { ui: 'other' }, { ui: 'embedded', amount: 1 }])
    assert.equal(
      (await open(gift.giftId, gift.receiptToken, body)).status,
      400,
      JSON.stringify(body),
    );
  assert.equal((await rowOf(gift.giftId)).provider_reference, null);
});

test('a whole card payment on TipMe’s page: only the signed webhook pays it, and the secret is in one answer', async () => {
  const gift = await newGift({ email: EMAIL });
  assert.equal(gift.checkoutUrl, `${WEB}/give/pay/${gift.giftId}`);
  const held = await organisationHeld(database.db, org.organisationId);

  const before = await read(gift.giftId, gift.receiptToken);
  assert.equal(before.headers.get('cache-control'), 'private, no-store');
  const { now, ...view } = (await before.json()).data;
  assert.ok(Math.abs(Date.parse(now) - Date.now()) < 60_000);
  assert.deepEqual(view, {
    status: 'pending',
    organisation: { name: 'Grace Assembly', slug: 'grace', logoPath: null },
    branch: null,
    category: 'Offering',
    currency: 'NGN',
    amountMinor: '600000',
    methods: view.methods,
    payment: { open: false, ui: null, expiresAt: null },
    scriptUrl: '/v1/mock-provider/browser/script.js',
  });
  assert.ok(view.methods.includes('card'));

  const opened = await openedOf(gift, 'embedded');
  assert.match(opened.clientSecret, /^mock_secret_/);
  // Again, and asking for the other page: the one payment.
  for (const ui of ['embedded', 'hosted'])
    assert.deepEqual(await openedOf(gift, ui), opened);
  const during = await (await read(gift.giftId, gift.receiptToken)).text();
  assert.deepEqual(JSON.parse(during).data.payment, {
    open: true,
    ui: 'embedded',
    expiresAt: opened.expiresAt,
  });
  for (const hidden of [opened.clientSecret, EMAIL, 'example.com'])
    assert.equal(during.includes(hidden), false, hidden);

  const { clientSecret: secret } = opened;
  await partner('email', { secret, email: EMAIL });
  // Declined: the gift is still waiting, and the same payment can be tried again.
  assert.deepEqual(
    await partner('confirm', { secret, method: 'card', card: 'declined' }),
    { result: 'declined' },
  );
  assert.equal((await viewOf(gift)).status, 'pending');
  assert.deepEqual(
    await partner('confirm', { secret, method: 'card', card: 'ok' }),
    { result: 'succeeded' },
  );
  assert.equal(await until(() => statusOf(gift), 'successful'), 'successful');
  const row = await rowOf(gift.giftId);
  assert.equal(row.method, 'card');
  assert.equal(JSON.stringify(row).includes(secret), false);
  // Booked once, less TipMe's 3% of ₦6,000.
  assert.equal(
    (await organisationHeld(database.db, org.organisationId)) - held,
    582000n,
  );
  assert.equal((await viewOf(gift)).payment.open, false);
  assert.equal(
    await codeOf(await open(gift.giftId, gift.receiptToken), 409),
    'GIFT_NOT_PAYABLE',
  );
  for (const hidden of [secret, EMAIL])
    assert.equal(JSON.stringify(stack.logs).includes(hidden), false);
});

test('a whole bank transfer: the account is for exactly the gift, and the money arrives by itself', async () => {
  const gift = await newGift();
  const { clientSecret: secret } = await openedOf(gift, 'embedded');
  await partner('email', { secret, email: EMAIL });
  const asked = await partner('confirm', { secret, method: 'bank_transfer' });
  assert.equal(asked.result, 'transfer');
  assert.equal(Number(asked.instructions.amount), 6000);
  assert.equal((await viewOf(gift)).status, 'pending');
  assert.equal(
    await until(() => statusOf(gift), 'successful', 150),
    'successful',
  );
  assert.equal((await rowOf(gift.giftId)).method, 'bank_transfer');
});

test('the hold, and an organisation that stopped, refuse opening; a payment already open still finishes', async () => {
  const waiting = await newGift();
  const going = await newGift();
  const opened = await openedOf(going, 'embedded');

  await setSwitch(database.pool, 'live_payments', false);
  assert.equal(
    await codeOf(await open(waiting.giftId, waiting.receiptToken), 409),
    'GIVING_NOT_OPEN',
  );
  assert.deepEqual(await openedOf(going, 'embedded'), opened);
  await setSwitch(database.pool, 'live_payments', true);

  const status = (value) =>
    database.pool.query(
      `UPDATE giving_organisations SET status = $2,
              suspended_at = CASE WHEN $2 = 'suspended' THEN now() END,
              suspended_reason = CASE WHEN $2 = 'suspended' THEN 'checking' END
        WHERE id = $1`,
      [org.organisationId, value],
    );
  try {
    await status('suspended');
    assert.equal(
      await codeOf(await open(waiting.giftId, waiting.receiptToken), 409),
      'GIVING_NOT_TAKING_GIFTS',
    );
    assert.deepEqual(await openedOf(going, 'embedded'), opened);
  } finally {
    await status('verified');
  }
  assert.equal((await rowOf(waiting.giftId)).provider_reference, null);

  await setSwitch(database.pool, 'giving', false);
  assert.equal((await open(waiting.giftId, waiting.receiptToken)).status, 404);
  assert.equal((await read(waiting.giftId, waiting.receiptToken)).status, 404);
});

test('the switch: off, gifts open the partner’s page; one waiting on ours goes there; one open stays', async () => {
  const waiting = await newGift();
  const going = await newGift();
  const opened = await openedOf(going, 'embedded');
  await setSwitch(database.pool, 'own_checkout_gifts', false);

  const made = await newGift();
  assert.match(made.checkoutUrl, /\/mock-checkout\/platform:mock_collect_/);
  const moved = await openedOf(waiting, 'embedded');
  assert.equal(moved.ui, 'hosted');
  assert.match(moved.checkoutUrl, /\/mock-checkout\/platform:mock_collect_/);
  assert.deepEqual((await viewOf(waiting)).payment.ui, 'hosted');
  assert.deepEqual(await openedOf(going, 'embedded'), opened);
  // A gift made for the partner's page is never moved to ours.
  assert.deepEqual(await openedOf(made, 'embedded'), {
    ui: 'hosted',
    checkoutUrl: made.checkoutUrl,
  });
});

test('a gift paid straight to the organisation keeps the partner’s page', async () => {
  const gift = await newGift({ organisation: 'own-account' });
  assert.match(gift.checkoutUrl, /\/mock-checkout\/mock_gift_/);
});

test('one gift is asked about at most 30 times a minute; another gift is not held up', async () => {
  const gift = await newGift();
  const other = await newGift();
  let allowed = 0;
  let refused;
  // Two windows' worth, in case a minute turns over in between.
  while (allowed <= 60) {
    const response = await read(gift.giftId, gift.receiptToken);
    if (response.status === 429) {
      refused = response;
      break;
    }
    assert.equal(response.status, 200);
    allowed += 1;
  }
  assert.ok(refused, 'never refused');
  assert.ok(allowed >= 30);
  assert.equal(await codeOf(refused, 429), 'RATE_LIMITED');
  assert.equal((await read(other.giftId, other.receiptToken)).status, 200);
});
