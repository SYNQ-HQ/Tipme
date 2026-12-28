import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  expireDuePeriods,
  linkStorePurchase,
  mailSealing,
  myProState,
  OperationError,
  requestProPurchase,
  sendProReminders,
  setStaffPro,
  startPaidPeriod,
  syncStoreSubscriptions,
} from '../../dist/index.js';
import { StoreUnavailableError } from '../../../payments/dist/index.js';
import { ADA, proClockAfter, TOBI, useDatabase } from './helpers.mjs';

// Pro bought in the phone app (ADR-0019). A pretend store stands in: nothing reaches Apple or Google.
const sealing = mailSealing(Buffer.alloc(32, 9));
const DAY = 86_400_000;
let NOW;
const day = (n) => new Date(NOW.getTime() + n * DAY);

async function setup(t) {
  const db = await useDatabase(t);
  await db.fresh();
  NOW = proClockAfter(new Date());
  await db.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now()
       WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [ADA],
  );
  return db;
}

const bought = (over = {}) => ({
  store: 'apple',
  reference: '1001',
  productId: 'xyz.usetipme.app.pro.month',
  sandbox: false,
  account: ADA,
  state: 'ACTIVE',
  startedAt: NOW,
  paidUntil: day(30),
  coveredUntil: day(30),
  renews: true,
  payment: { reference: '1001', priceMilli: 4900000n, currency: 'NGN' },
  replaces: null,
  ...over,
});

/** A pretend store: answers each purchase from `sells`; an Error is thrown. */
function shop(store = 'apple') {
  const sells = new Map();
  const asked = [];
  const confirmed = [];
  return {
    store,
    sells,
    asked,
    confirmed,
    async read(purchase, options) {
      asked.push({ purchase, ...options });
      const answer = sells.get(purchase) ?? null;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    async confirm(reference) {
      confirmed.push(reference);
    },
  };
}
const link = (db, reader, over = {}) =>
  linkStorePurchase(db.db, {
    profileId: ADA,
    purchase: '1001',
    reader,
    sandbox: false,
    now: NOW,
    ...over,
  });
const sync = (db, apple, now, over = {}) =>
  syncStoreSubscriptions(db.db, {
    readers: { apple, google: null },
    now,
    sealing,
    ...over,
  });
const q = (db, text, values = []) =>
  db.pool.query(text, values).then((result) => result.rows);
const planOf = async (db, id = ADA) =>
  (await q(db, 'SELECT plan FROM profiles WHERE id = $1', [id]))[0].plan;
const refused = (code) => (error) =>
  error instanceof OperationError && error.code === code;

test('what the store confirms turns Pro on, once, and writes nothing to the ledger', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  const [ledger] = await q(
    db,
    'SELECT count(*)::int n FROM ledger_transactions',
  );
  const first = await link(db, reader);
  assert.equal(first.planChanged, true);
  assert.equal(await planOf(db), 'pro');
  const again = await link(db, reader);
  assert.equal(again.planChanged, false);
  assert.equal(await db.count('store_subscriptions'), 1);
  const payments = await q(db, 'SELECT * FROM store_payments');
  assert.equal(payments.length, 1);
  assert.equal(payments[0].price_milli, '4900000');
  assert.equal(payments[0].currency, 'NGN');
  assert.deepEqual(
    (await q(db, 'SELECT count(*)::int n FROM ledger_transactions'))[0],
    ledger,
  );
  assert.deepEqual(reader.confirmed, ['1001', '1001']);
});

test('the same purchase sent many times at once is one subscription', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  const all = await Promise.all(
    Array.from({ length: 6 }, () => link(db, reader)),
  );
  assert.equal(all.filter((one) => one.planChanged).length, 1);
  assert.equal(await db.count('store_subscriptions'), 1);
  assert.equal(await db.count('store_payments'), 1);
});

test('a purchase that isn’t there, isn’t this person’s, isn’t paid or is over changes nothing', async (t) => {
  const db = await setup(t);
  const reader = shop();
  for (const [answer, code] of [
    [null, 'STORE_PURCHASE_NOT_FOUND'],
    [bought({ account: TOBI }), 'STORE_PURCHASE_OTHER_ACCOUNT'],
    [bought({ account: null }), 'STORE_PURCHASE_OTHER_ACCOUNT'],
    [bought({ state: 'PENDING', payment: null }), 'STORE_PURCHASE_PENDING'],
    [
      bought({ state: 'ENDED', paidUntil: day(-1), coveredUntil: day(-1) }),
      'STORE_PURCHASE_ENDED',
    ],
    [bought({ state: 'REVOKED' }), 'STORE_PURCHASE_ENDED'],
  ]) {
    reader.sells.set('1001', answer);
    await assert.rejects(link(db, reader), refused(code), code);
  }
  reader.sells.set('1001', new StoreUnavailableError('apple', 'no answer'));
  await assert.rejects(link(db, reader), StoreUnavailableError);
  assert.equal(await planOf(db), 'free');
  assert.equal(await db.count('store_subscriptions'), 0);
  assert.deepEqual(reader.confirmed, []);
});

test('failing to tell the store it was delivered never loses the Pro that was paid for', async (t) => {
  const db = await setup(t);
  const reader = shop('google');
  reader.sells.set('tok', bought({ store: 'google', reference: 'tok' }));
  reader.confirm = async () => {
    throw new StoreUnavailableError('google', 'no answer');
  };
  const done = await link(db, reader, { purchase: 'tok' });
  assert.equal(done.confirmed, false);
  assert.equal(await planOf(db), 'pro');
});

test('the plan says who it is paid through, until when, and that the website can’t charge too', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  const state = await myProState(db.db, ADA, day(1));
  assert.equal(state.plan, 'pro');
  assert.deepEqual(state.current, {
    startsAt: NOW,
    endsAt: day(30),
    graceEndsAt: day(30),
    paidBy: 'app_store',
  });
  assert.deepEqual(state.store, {
    name: 'apple',
    renews: true,
    paidUntil: day(30),
    paymentFailed: false,
  });
  await assert.rejects(
    requestProPurchase(db.db, {
      subject: { profileId: ADA },
      method: 'card',
      expectedAmountMinor: state.price.amountMinor,
      idempotencyKey: randomUUID(),
      now: day(1),
    }),
    refused('PRO_PAID_IN_STORE'),
  );
  assert.equal(await db.count('pro_purchases'), 0);
});

test('a renewal keeps Pro on with no gap and is recorded once', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  assert.deepEqual(await sync(db, reader, day(0.1)), {
    read: 0,
    failed: 0,
    changed: [],
  });
  // Due, and the store has already renewed it.
  reader.sells.set(
    '1001',
    bought({
      paidUntil: day(60),
      coveredUntil: day(60),
      payment: { reference: '1002', priceMilli: 4900000n, currency: 'NGN' },
    }),
  );
  const result = await sync(db, reader, day(30.01));
  assert.deepEqual(result, { read: 1, failed: 0, changed: [] });
  assert.equal(await planOf(db), 'pro');
  assert.equal(await db.count('store_payments'), 2);
});

test('a refund made at the store turns Pro off at the next look, and the person is told once', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  reader.sells.set('1001', bought({ state: 'REVOKED', renews: false }));
  const result = await sync(db, reader, day(0.5));
  assert.deepEqual(
    result.changed.map(({ profileId, plan }) => ({ profileId, plan })),
    [{ profileId: ADA, plan: 'free' }],
  );
  assert.equal(await planOf(db), 'free');
  await sync(db, reader, day(1));
  const mails = await q(
    db,
    `SELECT 1 FROM mail_messages WHERE type = 'pro_ended'`,
  );
  assert.equal(mails.length, 1);
  assert.equal((await myProState(db.db, ADA, day(1))).store, null);
});

test('a card the store can’t charge: Pro stays through the store’s grace, then stops, and comes back if it’s paid', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  reader.sells.set('1001', bought({ state: 'GRACE', coveredUntil: day(36) }));
  await sync(db, reader, day(30.01));
  assert.equal(await planOf(db), 'pro');
  assert.equal(
    (await myProState(db.db, ADA, day(31))).store.paymentFailed,
    true,
  );
  reader.sells.set('1001', bought({ state: 'RETRY' }));
  await sync(db, reader, day(36.01));
  assert.equal(await planOf(db), 'free');
  const state = await myProState(db.db, ADA, day(37));
  assert.equal(state.current, null);
  assert.equal(state.store.paymentFailed, true);
  reader.sells.set(
    '1001',
    bought({
      paidUntil: day(67),
      coveredUntil: day(67),
      payment: { reference: '1003', priceMilli: 4900000n, currency: 'NGN' },
    }),
  );
  await sync(db, reader, day(37));
  assert.equal(await planOf(db), 'pro');
});

test('a store that can’t be reached never drops Pro at once; one that can’t be for days does', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  reader.sells.set('1001', new StoreUnavailableError('apple', 'no answer'));
  assert.equal((await sync(db, reader, day(30.01))).failed, 1);
  assert.equal(await planOf(db), 'pro');
  // Asked again only a few minutes later.
  assert.equal((await sync(db, reader, day(30.011))).failed, 0);
  await sync(db, reader, day(33.5));
  assert.equal(await planOf(db), 'free');
  reader.sells.set(
    '1001',
    bought({ paidUntil: day(60), coveredUntil: day(60) }),
  );
  await sync(db, reader, day(34));
  assert.equal(await planOf(db), 'pro');
});

test('one store failing never stops the others being read', async (t) => {
  const db = await setup(t);
  const apple = shop();
  apple.sells.set('1001', bought());
  await link(db, apple);
  apple.sells.set(
    '2001',
    bought({ reference: '2001', account: TOBI, payment: null }),
  );
  await link(db, apple, { profileId: TOBI, purchase: '2001' });
  apple.sells.set('1001', new Error('anything'));
  apple.sells.set(
    '2001',
    bought({ reference: '2001', account: TOBI, state: 'ENDED' }),
  );
  const result = await sync(db, apple, day(30.01));
  assert.equal(result.failed, 1);
  assert.equal(await planOf(db, TOBI), 'free');
});

test('one subscription that can’t be written down never holds up the ones behind it', async (t) => {
  const db = await setup(t);
  const apple = shop();
  apple.sells.set('1001', bought());
  await link(db, apple);
  apple.sells.set(
    '2001',
    bought({
      reference: '2001',
      account: TOBI,
      payment: null,
      paidUntil: day(30.001),
      coveredUntil: day(30.001),
    }),
  );
  await link(db, apple, { profileId: TOBI, purchase: '2001' });
  // An answer the table refuses, every time it is asked.
  apple.sells.set('1001', bought({ state: 'SOMETHING_NEW' }));
  apple.sells.set(
    '2001',
    bought({ reference: '2001', account: TOBI, state: 'ENDED' }),
  );
  // Ada's comes first, and the run has room for one.
  const first = await sync(db, apple, day(30.01), { limit: 1 });
  assert.deepEqual([first.read, first.failed], [0, 1]);
  const second = await sync(db, apple, day(30.01), { limit: 1 });
  assert.deepEqual([second.read, second.failed], [1, 0]);
  assert.equal(await planOf(db, TOBI), 'free');
  // Hers is asked again later, not at once and not never.
  const [{ next }] = await q(
    db,
    `SELECT next_read_at AS next FROM store_subscriptions WHERE reference = '1001'`,
  );
  assert.ok(next > day(30.01));
});

test('the store has forgotten it: it is over', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  reader.sells.set('1001', null);
  await sync(db, reader, day(30.01));
  assert.equal(await planOf(db), 'free');
});

test('signed up again on the same Apple account for another page: only that page has Pro', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  reader.sells.set('1001', bought({ account: TOBI }));
  const moved = await link(db, reader, { profileId: TOBI });
  assert.equal(moved.planChanged, true);
  assert.equal(await planOf(db, TOBI), 'pro');
  assert.equal(await planOf(db, ADA), 'free');
  assert.equal(await db.count('store_subscriptions'), 1);
});

test('Google’s new token for the same subscription ends the old one', async (t) => {
  const db = await setup(t);
  const reader = shop('google');
  const one = bought({ store: 'google', reference: 'old' });
  reader.sells.set('old', one);
  await link(db, reader, { purchase: 'old' });
  reader.sells.set('new', {
    ...one,
    reference: 'new',
    replaces: 'old',
    payment: null,
  });
  await link(db, reader, { purchase: 'new' });
  const rows = await q(
    db,
    'SELECT reference, state FROM store_subscriptions ORDER BY 1',
  );
  assert.deepEqual(rows, [
    { reference: 'new', state: 'ACTIVE' },
    { reference: 'old', state: 'ENDED' },
  ]);
});

test('Pro from staff, or a month paid on the website, outlives the store’s', async (t) => {
  const db = await setup(t);
  const reader = shop();
  reader.sells.set('1001', bought());
  await link(db, reader);
  await db.db.transaction((tx) => setStaffPro(tx, ADA, true, NOW));
  reader.sells.set('1001', bought({ state: 'ENDED' }));
  await sync(db, reader, day(1));
  assert.equal(await planOf(db), 'pro');
});

test('a website month ending while the store’s runs: no “your month has ended”, no reminder, Pro stays', async (t) => {
  const db = await setup(t);
  const { rows } = await db.pool.query(
    `INSERT INTO pro_purchases (id, profile_id, method, price_id, amount_minor, currency, status,
                                idempotency_key, fingerprint)
     VALUES (gen_random_uuid(), $1, 'card', (SELECT id FROM pro_prices WHERE plan = 'personal' LIMIT 1),
             250000, 'NGN', 'PAID', $2, 'f') RETURNING id`,
    [ADA, randomUUID()],
  );
  const month = await db.db.transaction((tx) =>
    startPaidPeriod(tx, {
      profileId: ADA,
      purchaseId: rows[0].id,
      paidBy: 'card',
      amountMinor: 250000n,
      currency: 'NGN',
      now: NOW,
    }),
  );
  const reader = shop();
  reader.sells.set(
    '1001',
    bought({ paidUntil: day(90), coveredUntil: day(90) }),
  );
  await link(db, reader);
  const near = new Date(month.endsAt.getTime() - DAY / 2);
  assert.equal(
    (await sendProReminders(db.db, { now: near, sealing })).queued,
    0,
  );
  await expireDuePeriods(db.db, {
    now: new Date(month.endsAt.getTime() + 60_000),
    sealing,
  });
  await expireDuePeriods(db.db, {
    now: new Date(month.endsAt.getTime() + 4 * DAY),
    sealing,
  });
  assert.equal(await planOf(db), 'pro');
  assert.equal(
    (await q(db, `SELECT 1 FROM mail_messages WHERE type LIKE 'pro_%'`)).length,
    0,
  );
});

test('bought in the days after a website month ended: the plan is the store’s, not the month that ended', async (t) => {
  const db = await setup(t);
  const { rows } = await db.pool.query(
    `INSERT INTO pro_purchases (id, profile_id, method, price_id, amount_minor, currency, status,
                                idempotency_key, fingerprint)
     VALUES (gen_random_uuid(), $1, 'card', (SELECT id FROM pro_prices WHERE plan = 'personal' LIMIT 1),
             250000, 'NGN', 'PAID', $2, 'f') RETURNING id`,
    [ADA, randomUUID()],
  );
  const web = await db.db.transaction((tx) =>
    startPaidPeriod(tx, {
      profileId: ADA,
      purchaseId: rows[0].id,
      paidBy: 'card',
      amountMinor: 250000n,
      currency: 'NGN',
      now: NOW,
    }),
  );
  const paidBy = async (now) =>
    (await myProState(db.db, ADA, now)).current.paidBy;
  const inGrace = new Date(web.endsAt.getTime() + DAY);
  assert.equal(await paidBy(inGrace), 'card');
  const reader = shop();
  reader.sells.set(
    '1001',
    bought({
      startedAt: inGrace,
      paidUntil: day(90),
      coveredUntil: day(90),
    }),
  );
  await link(db, reader, { now: inGrace });
  assert.equal(await paidBy(inGrace), 'app_store');
  // A website month still running is the one they are on.
  assert.equal(await paidBy(new Date(web.endsAt.getTime() - DAY)), 'card');
});

test('a store that is down is given up on after three tries a run, so the job never hangs on it', async (t) => {
  const db = await setup(t);
  const apple = shop();
  apple.sells.set('1001', bought());
  await link(db, apple);
  // Nine more like it, all due.
  for (let i = 2; i <= 10; i += 1)
    await db.pool.query(
      `INSERT INTO store_subscriptions
         SELECT (jsonb_populate_record(s, jsonb_build_object('id', gen_random_uuid(), 'reference', $1::text))).*
           FROM store_subscriptions s WHERE reference = '1001'`,
      [String(1000 + i)],
    );
  const down = shop();
  for (let i = 1; i <= 10; i += 1)
    down.sells.set(
      String(1000 + i),
      new StoreUnavailableError('apple', 'no answer'),
    );
  const result = await sync(db, down, day(30));
  assert.equal(down.asked.length, 3);
  assert.equal(result.failed, 3);
  // The rest are still due, and the next run takes up where this one stopped.
  await sync(db, down, day(30));
  assert.equal(new Set(down.asked.map((ask) => ask.purchase)).size, 6);
});
