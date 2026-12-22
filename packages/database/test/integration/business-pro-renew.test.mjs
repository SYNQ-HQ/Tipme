import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  businessAutoRenewState,
  businessProState,
  buyBusinessPro,
  confirmProCheckout,
  currentProPrice,
  DEMO_PROFILES,
  expireDuePeriods,
  mailSealing,
  queueBusinessProPriceNotices,
  reconcileProPurchases,
  recordBusinessSavedCard,
  renewBusinessesAutomatically,
  renewProAutomatically,
  sendBusinessProReminders,
  sendProReminders,
  turnOffBusinessAutoRenew,
} from '../../dist/index.js';
import { UncertainProviderOutcomeError } from '../../../payments/dist/index.js';
import { seedBusiness, seedManager, seedMember } from './business-fixtures.mjs';
import { proClockAfter, TOBI, useDatabase } from './helpers.mjs';

/*
 * Business Pro, plan Task B2: reminders, renewal on the owner's saved card, and the end of a month.
 * A pretend partner stands in: nothing here reaches the network.
 */
const sealing = mailSealing(Buffer.alloc(32, 9));
const ADA_USER = DEMO_PROFILES[0].userId;
const TOBI_USER = DEMO_PROFILES[1].userId;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PRICE = 500000n;
let NOW = new Date();
const plus = (date, ms) => new Date(new Date(date).getTime() + ms);

function partner() {
  return {
    checkouts: [],
    customers: [],
    charges: [],
    reads: new Map(),
    chargeAnswer: 'pending',
    async createPlatformCustomer(input) {
      this.customers.push(input);
      return { customerReference: `cust_${input.idempotencyKey}` };
    },
    async initializePlatformCheckout(input) {
      this.checkouts.push(input);
      if (this.checkoutLost) {
        this.checkoutLost = false;
        throw new UncertainProviderOutcomeError(input.purchaseId, 'lost');
      }
      return {
        providerReference: `platform:cs_${input.purchaseId}`,
        checkoutUrl: `https://checkout.example/cs_${input.purchaseId}`,
        expiresAt: plus(NOW, 30 * 60_000),
      };
    },
    async chargeSavedCard(input) {
      this.charges.push(input);
      if (this.chargeAnswer === 'lost')
        throw new UncertainProviderOutcomeError(input.reference, 'lost');
      return {
        providerReference: `platform-charge:ch_${input.reference}`,
        status: this.chargeAnswer === 'declined' ? 'failed' : 'pending',
      };
    },
    async verifyTransaction(reference) {
      return (
        this.reads.get(reference) ?? {
          status: 'pending',
          amountMinor: PRICE,
          currency: 'NGN',
          feeMinor: 0n,
        }
      );
    },
  };
}
const paid = {
  status: 'succeeded',
  amountMinor: PRICE,
  currency: 'NGN',
  feeMinor: 10000n,
  method: 'NGN_CARD',
};

async function setup(t) {
  const db = await useDatabase(t);
  await db.fresh();
  const price = await currentProPrice(db.db, plus(new Date(), DAY), 'business');
  NOW = proClockAfter(price.effectiveFrom);
  const q = (text, values = []) =>
    db.pool.query(text, values).then((result) => result.rows);
  for (const [userId, email] of [
    [ADA_USER, 'ada@example.com'],
    [TOBI_USER, 'tobi@example.com'],
  ])
    await q(
      'UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1',
      [userId, email],
    );
  const biz = await seedBusiness(db);
  const fake = partner();
  const buy = (options = {}) =>
    buyBusinessPro(db.db, {
      businessId: biz.businessId,
      userId: ADA_USER,
      expectedAmountMinor: PRICE,
      idempotencyKey: randomUUID(),
      provider: fake,
      providerName: 'bachs',
      successUrl: 'https://usetipme.xyz/back',
      cancelUrl: 'https://usetipme.xyz/back',
      now: NOW,
      ...options,
    });
  const confirm = (purchaseId, verified = paid, now = NOW) =>
    confirmProCheckout(db.db, { purchaseId, verified, now, sealing });
  /** A month bought now; with `card`, auto-renew ticked and the card saved. */
  const month = async ({ card = false } = {}) => {
    const bought = await buy(card ? { autoRenew: fake } : {});
    await confirm(bought.purchaseId);
    if (card)
      assert.equal(
        await recordBusinessSavedCard(db.db, {
          provider: 'bachs',
          customerReference: fake.checkouts.at(-1).saveCard.customerReference,
          paymentMethodReference: 'pm_1',
          now: NOW,
        }),
        biz.businessId,
      );
    const [period] = await q(
      'SELECT id, ends_at, grace_ends_at FROM pro_periods WHERE purchase_id = $1',
      [bought.purchaseId],
    );
    return period;
  };
  const mails = (type) =>
    q(
      'SELECT user_id, dedupe_key FROM mail_messages WHERE type = $1 ORDER BY dedupe_key',
      [type],
    );
  const renew = (now, more = {}) =>
    renewBusinessesAutomatically(db.db, {
      provider: fake,
      providerName: 'bachs',
      now,
      sealing,
      ...more,
    });
  const remind = (now, autoRenewOn = true) =>
    sendBusinessProReminders(db.db, { now, sealing, autoRenewOn });
  return { db, q, biz, fake, buy, confirm, month, mails, renew, remind };
}
const purchases = (q) =>
  q(
    `SELECT id, status, bought_by, renews_period_id FROM pro_purchases WHERE method = 'saved_card'`,
  );

test('opting in saves the paying owner’s card for the business, under its own customer', async (t) => {
  const { db, biz, fake, month, q } = await setup(t);
  await month({ card: true });
  assert.equal(fake.customers[0].email, 'ada@example.com');
  assert.equal(
    fake.customers[0].idempotencyKey,
    `tipme-pro-customer-business-${biz.businessId}-${ADA_USER}`,
  );
  assert.deepEqual(await businessAutoRenewState(db.db, biz.businessId), {
    on: true,
    source: 'saved_card',
    setBy: ADA_USER,
  });
  assert.equal((await q('SELECT 1 FROM pro_auto_renew')).length, 0);
});

test('a saved card nobody opted into is ignored', async (t) => {
  const { db } = await setup(t);
  assert.equal(
    await recordBusinessSavedCard(db.db, {
      provider: 'bachs',
      customerReference: 'cust_stranger',
      paymentMethodReference: 'pm_9',
      now: NOW,
    }),
    null,
  );
});

test('charged once, a day before the end, at the business price; the read-back queues the month', async (t) => {
  const { db, biz, fake, month, mails, renew, q } = await setup(t);
  const period = await month({ card: true });
  await renew(plus(period.ends_at, -2 * DAY));
  assert.equal(fake.charges.length, 0);
  const at = plus(period.ends_at, -23 * HOUR);
  assert.deepEqual(await renew(at), { charged: 1, retried: 0 });
  assert.deepEqual(await renew(plus(at, HOUR)), { charged: 0, retried: 0 });
  // The personal sweep never touches it.
  await renewProAutomatically(db.db, {
    provider: fake,
    providerName: 'bachs',
    now: at,
    sealing,
  });
  assert.equal(fake.charges.length, 1);
  const [purchase] = await purchases(q);
  assert.equal(purchase.status, 'PENDING');
  assert.equal(purchase.bought_by, ADA_USER);
  assert.equal(purchase.renews_period_id, period.id);
  assert.equal(fake.charges[0].amountMinor, PRICE);
  assert.equal(fake.charges[0].paymentMethodReference, 'pm_1');
  assert.equal(fake.charges[0].idempotencyKey, `tipme-pro-${purchase.id}`);
  // Processing is not success.
  assert.equal((await businessProState(db.db, biz.businessId, at)).next, null);
  fake.reads.set(`platform-charge:ch_${purchase.id}`, paid);
  const result = await reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now: plus(at, 10 * 60_000),
    sealing,
    minAgeMs: 0,
  });
  assert.deepEqual(result.settled, [
    { profileId: null, businessId: biz.businessId },
  ]);
  const { next } = await businessProState(db.db, biz.businessId, at);
  assert.equal(next.startsAt.getTime(), new Date(period.ends_at).getTime());
  assert.ok(
    (await mails('business_pro_receipt')).some(
      (m) =>
        m.dedupe_key === `business_pro_receipt.${purchase.id}` &&
        m.user_id === ADA_USER,
    ),
  );
  assert.equal((await mails('pro_receipt')).length, 0);
});

test('a refused card tells every owner once, isn’t tried again, and grace runs', async (t) => {
  const { db, biz, fake, month, mails, renew, remind, q } = await setup(t);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  fake.chargeAnswer = 'declined';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  await renew(plus(at, 2 * HOUR));
  assert.equal(fake.charges.length, 1);
  assert.equal((await purchases(q))[0].status, 'FAILED');
  assert.deepEqual(
    (await mails('business_pro_renewal_failed')).map((m) => m.user_id).sort(),
    [ADA_USER, TOBI_USER].sort(),
  );
  // That mail says it; no reminder on top.
  assert.deepEqual(await remind(at), { queued: 0 });
  await expireDuePeriods(db.db, { now: plus(period.ends_at, HOUR), sealing });
  assert.equal(
    (await businessProState(db.db, biz.businessId, plus(period.ends_at, HOUR)))
      .plan,
    'pro',
  );
});

test('a refusal found by the read-back is told the same way', async (t) => {
  const { db, fake, month, mails, renew, q } = await setup(t);
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  const [purchase] = await purchases(q);
  fake.reads.set(`platform-charge:ch_${purchase.id}`, {
    ...paid,
    status: 'failed',
  });
  await reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now: plus(at, 10 * 60_000),
    sealing,
    minAgeMs: 0,
  });
  assert.equal((await purchases(q))[0].status, 'FAILED');
  assert.equal((await mails('business_pro_renewal_failed')).length, 1);
});

test('a lost answer stays unknown and is asked again only with the same key, even while held', async (t) => {
  const { fake, month, renew, q } = await setup(t);
  fake.chargeAnswer = 'lost';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  assert.equal((await purchases(q))[0].status, 'UNKNOWN');
  fake.chargeAnswer = 'pending';
  // Not before a few minutes have passed.
  await renew(plus(at, 60_000));
  assert.equal(fake.charges.length, 1);
  assert.deepEqual(await renew(plus(at, 10 * 60_000), { held: true }), {
    charged: 0,
    retried: 1,
  });
  assert.equal(fake.charges[1].idempotencyKey, fake.charges[0].idempotencyKey);
  const rows = await purchases(q);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'PENDING');
});

test('held, nothing new is charged; after the hold a month still in grace is caught up once', async (t) => {
  const { fake, month, renew } = await setup(t);
  const period = await month({ card: true });
  await renew(plus(period.ends_at, -23 * HOUR), { held: true });
  assert.equal(fake.charges.length, 0);
  const holds = [
    { from: plus(period.ends_at, -DAY), to: plus(period.ends_at, HOUR) },
  ];
  await renew(plus(period.ends_at, 2 * HOUR), { holds });
  await renew(plus(period.ends_at, 3 * HOUR), { holds });
  assert.equal(fake.charges.length, 1);
});

test('nothing is charged once it is off, the card’s owner has left, or the business is suspended', async (t) => {
  const { db, biz, fake, month, renew, remind, q } = await setup(t);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await q(
    `UPDATE businesses SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
    [biz.businessId],
  );
  await renew(at);
  assert.equal(fake.charges.length, 0);
  await q(
    `UPDATE businesses SET status = 'verified', suspended_at = NULL, suspended_reason = NULL WHERE id = $1`,
    [biz.businessId],
  );
  await q(
    'UPDATE business_managers SET removed_at = now() WHERE business_id = $1 AND user_id = $2',
    [biz.businessId, ADA_USER],
  );
  assert.equal((await businessAutoRenewState(db.db, biz.businessId)).on, false);
  await renew(at);
  assert.equal(fake.charges.length, 0);
  // So the owner who is left is reminded instead.
  assert.deepEqual(await remind(at), { queued: 1 });
  await q(
    'UPDATE business_managers SET removed_at = NULL WHERE business_id = $1 AND user_id = $2',
    [biz.businessId, ADA_USER],
  );
  await turnOffBusinessAutoRenew(db.db, {
    businessId: biz.businessId,
    now: NOW,
  });
  await renew(at);
  assert.equal(fake.charges.length, 0);
});

test('the reminder goes to every owner once per month, 7 days before the end', async (t) => {
  const { db, biz, month, mails, remind } = await setup(t);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  const period = await month();
  assert.deepEqual(await remind(plus(period.ends_at, -8 * DAY)), { queued: 0 });
  assert.deepEqual(await remind(plus(period.ends_at, -7 * DAY)), { queued: 2 });
  assert.deepEqual(await remind(plus(period.ends_at, -HOUR)), { queued: 0 });
  assert.deepEqual(
    (await mails('business_pro_reminder')).map((m) => m.dedupe_key),
    [ADA_USER, TOBI_USER]
      .sort()
      .map((id) => `business_pro_reminder.${period.id}.${id}`),
  );
  // The personal sweep has nothing to say about it.
  await sendProReminders(db.db, {
    now: plus(period.ends_at, -DAY),
    sealing,
  });
  assert.equal((await mails('pro_renewal_reminder')).length, 0);
});

test('with the next month already paid, no reminder goes', async (t) => {
  const { month, remind, buy, confirm } = await setup(t);
  const period = await month();
  const next = await buy();
  await confirm(next.purchaseId);
  assert.deepEqual(await remind(plus(period.ends_at, -6 * DAY)), { queued: 0 });
});

test('a month that renews itself gets no reminder, unless auto-renew is switched off', async (t) => {
  const { month, remind } = await setup(t);
  const period = await month({ card: true });
  assert.deepEqual(await remind(plus(period.ends_at, -6 * DAY)), { queued: 0 });
  assert.deepEqual(await remind(plus(period.ends_at, -6 * DAY), false), {
    queued: 1,
  });
});

test('after grace every owner hears once that the business is on Free, and nobody is removed', async (t) => {
  const { db, biz, month, mails, q } = await setup(t);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  await seedMember(db, {
    locationId: biz.locations[0].id,
    profileId: DEMO_PROFILES[2]?.id ?? TOBI,
  });
  const members = () =>
    q('SELECT id FROM business_members WHERE left_at IS NULL');
  const before = await members();
  const period = await month();
  const end = plus(period.grace_ends_at, 1000);
  const { businessChanges } = await expireDuePeriods(db.db, {
    now: end,
    sealing,
  });
  await expireDuePeriods(db.db, { now: plus(end, HOUR), sealing });
  assert.deepEqual(businessChanges, [
    { businessId: biz.businessId, slug: biz.slug, plan: 'free' },
  ]);
  assert.equal((await mails('business_pro_ended')).length, 2);
  assert.deepEqual(await members(), before);
});

test('a new price is told once to every owner of a business that renews itself, and nobody else', async (t) => {
  const { db, biz, month, mails } = await setup(t);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  await seedBusiness(db); // another business, not on Pro
  const period = await month({ card: true });
  const notice = (priceId) =>
    db.db.transaction((tx) =>
      queueBusinessProPriceNotices(tx, sealing, {
        priceId,
        fromMinor: PRICE,
        toMinor: 650000n,
        now: NOW,
      }),
    );
  const priceId = randomUUID();
  assert.equal(await notice(priceId), 2);
  assert.equal(await notice(priceId), 0);
  assert.deepEqual(
    (await mails('business_pro_price_notice')).map((m) => m.dedupe_key).sort(),
    [ADA_USER, TOBI_USER]
      .map((id) => `business_pro_price.${priceId}.${biz.businessId}.${id}`)
      .sort(),
  );
  assert.ok(period);
  await turnOffBusinessAutoRenew(db.db, {
    businessId: biz.businessId,
    now: NOW,
  });
  assert.equal(await notice(randomUUID()), 0);
});

test('a checkout whose answer was lost is asked for again with the same key, and returns to the business', async (t) => {
  const { db, biz, fake, buy } = await setup(t);
  fake.checkoutLost = true;
  const bought = await buy();
  assert.equal(bought.status, 'UNKNOWN');
  await reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now: plus(NOW, HOUR),
    sealing,
    successUrl: 'https://usetipme.xyz/dashboard/settings#plan',
    cancelUrl: 'https://usetipme.xyz/dashboard/settings#plan',
  });
  assert.equal(fake.checkouts.length, 2);
  assert.equal(
    fake.checkouts[1].idempotencyKey,
    fake.checkouts[0].idempotencyKey,
  );
  assert.equal(
    fake.checkouts[1].successUrl,
    `https://usetipme.xyz/dashboard/business?business=${biz.businessId}#plan`,
  );
});
