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
  openIssueFromEvent,
  prepareProAutoRenew,
  queueBusinessProPriceNotices,
  reconcileProPurchases,
  recordBusinessSavedCard,
  recordSavedCard,
  renewBusinessesAutomatically,
  renewProAutomatically,
  resolveIssue,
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
    /** What the partner has under a reference: `found` is null (not found), an error, or a charge. */
    lookups: [],
    found: null,
    async findSavedCardCharge(input) {
      this.lookups.push(input);
      if (this.onLookup) await this.onLookup();
      if (this.found instanceof Error) throw this.found;
      return this.found;
    },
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

/** Who the bell told about this business, and what: [user, kind], by user. */
const notices = async (q, businessId) =>
  (
    await q(
      `SELECT user_id, kind FROM notifications
        WHERE business_id = $1 AND kind LIKE 'business_pro_%' ORDER BY user_id, kind`,
      [businessId],
    )
  ).map((row) => [row.user_id, row.kind]);
const bothOwners = (kind) =>
  [ADA_USER, TOBI_USER].sort().map((id) => [id, kind]);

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
  // And in the bell, once each, however often the sweep runs.
  assert.deepEqual(
    await notices(q, biz.businessId),
    bothOwners('business_pro_renewal_failed'),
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

test('the plan says the card was refused for this month, until the next month is paid by hand', async (t) => {
  const { db, biz, fake, buy, confirm, month, renew } = await setup(t);
  const refused = async (now) =>
    (await businessProState(db.db, biz.businessId, now)).renewalRefused;
  fake.chargeAnswer = 'declined';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  assert.equal(await refused(at), false);
  await renew(at);
  assert.equal(await refused(plus(at, HOUR)), true);
  // Still so in the days to pay, and over once they have passed.
  assert.equal(await refused(plus(period.ends_at, HOUR)), true);
  assert.equal(await refused(plus(period.grace_ends_at, HOUR)), false);
  const next = await buy({ now: plus(at, HOUR) });
  await confirm(next.purchaseId, paid, plus(at, HOUR));
  assert.equal(await refused(plus(at, 2 * HOUR)), false);
});

test('with auto-renew off there is no refusal to report', async (t) => {
  const { db, biz, fake, month, renew } = await setup(t);
  fake.chargeAnswer = 'declined';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  await turnOffBusinessAutoRenew(db.db, {
    businessId: biz.businessId,
    now: at,
  });
  assert.equal(
    (await businessProState(db.db, biz.businessId, at)).renewalRefused,
    false,
  );
});

test('an open purchase says whether paying it turns auto-renew on', async (t) => {
  const { db, biz, fake, buy, q } = await setup(t);
  const open = async () =>
    (await businessProState(db.db, biz.businessId, NOW)).openPurchase;
  await buy();
  assert.equal((await open()).startsAutoRenew, false);
  await q('DELETE FROM pro_purchases');
  await buy({ autoRenew: fake });
  assert.equal((await open()).startsAutoRenew, true);
});

/** The worker's part: the staff issue each review raised. Then `close` is staff settling them. */
async function reviewIssues(db, q) {
  for (const event of await q(
    `SELECT event_type, dedupe_key, payload FROM outbox_events
      WHERE event_type IN ('pro.amount_mismatch', 'pro.conflict')`,
  ))
    await openIssueFromEvent(db.db, {
      eventType: event.event_type,
      dedupeKey: event.dedupe_key,
      payload: event.payload,
    });
  return async () => {
    for (const { id } of await q(`SELECT id FROM issues WHERE status = 'open'`))
      await resolveIssue(db.db, {
        issueId: id,
        staffUserId: TOBI_USER,
        reason: 'Sent back at the partner',
        outcome: 'resolved_by_provider',
      });
  };
}
const short = { ...paid, amountMinor: PRICE - 100n };

test('a payment under review is reported and nothing more can be bought, until staff settle it', async (t) => {
  const { db, q, biz, buy, confirm } = await setup(t);
  const state = async () =>
    (await businessProState(db.db, biz.businessId, NOW)).paymentUnderReview;
  assert.equal(await state(), false);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  const key = randomUUID();
  const bought = await buy({ idempotencyKey: key });
  assert.equal((await confirm(bought.purchaseId, short)).outcome, 'review');
  const refused = { code: 'PRO_PAYMENT_IN_REVIEW' };
  // At once, before the worker has raised the issue, and while it is open.
  assert.equal(await state(), true);
  await assert.rejects(buy(), refused);
  await assert.rejects(buy({ userId: TOBI_USER }), refused);
  const settle = await reviewIssues(db, q);
  assert.equal(await state(), true);
  await assert.rejects(buy(), refused);
  // A retry of the same press still gets its own purchase, and another business can buy.
  assert.equal(
    (await buy({ idempotencyKey: key })).purchaseId,
    bought.purchaseId,
  );
  const other = await seedBusiness(db, { slug: 'other-cafe' });
  await buy({ businessId: other.businessId });

  await settle();
  assert.equal(await state(), false);
  const again = await buy();
  assert.equal(again.status, 'PENDING');
  // Settled once is settled: a second review is its own.
  await confirm(again.purchaseId, short);
  assert.equal(await state(), true);
  await assert.rejects(buy(), refused);
});

test('no card is charged for a month while a payment is under review', async (t) => {
  const { db, q, fake, buy, confirm, month, renew } = await setup(t);
  const period = await month({ card: true });
  const byHand = await buy();
  await confirm(byHand.purchaseId, short);
  const settle = await reviewIssues(db, q);
  const lastDay = plus(period.ends_at, -12 * HOUR);
  await renew(lastDay);
  assert.equal(fake.charges.length, 0);
  await settle();
  await renew(plus(lastDay, HOUR));
  assert.equal(fake.charges.length, 1);
});

test('sweeps running at once put each notice in the bell once', async (t) => {
  const { db, biz, fake, month, renew, remind, q } = await setup(t);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  const atOnce = (run) => Promise.all([run(), run(), run(), run()]);
  const period = await month();
  await atOnce(() => remind(plus(period.ends_at, -DAY)));
  assert.deepEqual(
    await notices(q, biz.businessId),
    bothOwners('business_pro_ending'),
  );
  await q('DELETE FROM notifications');
  const end = plus(period.grace_ends_at, 1000);
  await atOnce(() => expireDuePeriods(db.db, { now: end, sealing }));
  assert.deepEqual(
    await notices(q, biz.businessId),
    bothOwners('business_pro_ended'),
  );
  await q('DELETE FROM notifications');
  NOW = plus(end, DAY);
  fake.chargeAnswer = 'declined';
  const later = await month({ card: true });
  await atOnce(() => renew(plus(later.ends_at, -23 * HOUR)));
  assert.deepEqual(
    await notices(q, biz.businessId),
    bothOwners('business_pro_renewal_failed'),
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
  // Not before half an hour has passed.
  await renew(plus(at, 29 * 60_000));
  assert.equal(fake.charges.length, 1);
  assert.deepEqual(await renew(plus(at, 30 * 60_000), { held: true }), {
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
  const { db, biz, month, mails, remind, q } = await setup(t);
  await seedManager(db, { businessId: biz.businessId, userId: TOBI_USER });
  // A location manager is not told: only an owner can pay.
  const manager = randomUUID();
  await q(
    `INSERT INTO users (id, email, email_verified_at)
     VALUES ($1, 'manager@example.com', now())`,
    [manager],
  );
  await seedManager(db, {
    businessId: biz.businessId,
    userId: manager,
    locationId: biz.locations[0].id,
  });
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
  assert.deepEqual(
    await notices(q, biz.businessId),
    bothOwners('business_pro_ending'),
  );
  const [notice] = await q(
    `SELECT title, body FROM notifications WHERE kind = 'business_pro_ending' LIMIT 1`,
  );
  assert.equal(notice.title, 'Your Business Pro month ends soon');
  assert.match(
    notice.body,
    /^Business Pro for .+ ends on \d{1,2} \w+ \d{4}\. Renew to keep it, with no gap\.$/,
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
  assert.deepEqual(
    await notices(q, biz.businessId),
    bothOwners('business_pro_ended'),
  );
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

// ---- Review of PR #564 ----

const LOST_ALERTS = `SELECT payload FROM outbox_events WHERE event_type = 'pro.charge_unknown'`;
const reconcile = (db, fake, now) =>
  reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now,
    sealing,
    minAgeMs: 0,
  });
/** A second business of Ada's with a card on, its month ending with the first one's. */
async function secondBusiness({ db, q, fake }) {
  const biz = await seedBusiness(db);
  const bought = await buyBusinessPro(db.db, {
    businessId: biz.businessId,
    userId: ADA_USER,
    expectedAmountMinor: PRICE,
    idempotencyKey: randomUUID(),
    provider: fake,
    providerName: 'bachs',
    successUrl: 'https://usetipme.xyz/back',
    cancelUrl: 'https://usetipme.xyz/back',
    autoRenew: fake,
    now: NOW,
  });
  await confirmProCheckout(db.db, {
    purchaseId: bought.purchaseId,
    verified: paid,
    now: NOW,
    sealing,
  });
  await recordBusinessSavedCard(db.db, {
    provider: 'bachs',
    customerReference: fake.checkouts.at(-1).saveCard.customerReference,
    paymentMethodReference: 'pm_2',
    now: NOW,
  });
  assert.equal(
    (await q('SELECT 1 FROM business_pro_auto_renew WHERE enabled')).length,
    2,
  );
  return biz.businessId;
}

for (const how of ['turned off', 'its owner removed', 'its card replaced'])
  test(`a renewal ${how} while an earlier charge is waiting is not charged`, async (t) => {
    const all = await setup(t);
    const { db, biz, fake, month, renew, q } = all;
    const period = await month({ card: true });
    const second = await secondBusiness(all);
    const ids = { pm_1: biz.businessId, pm_2: second };
    const charge = fake.chargeSavedCard;
    fake.chargeSavedCard = async function (input) {
      const other =
        ids[input.paymentMethodReference === 'pm_1' ? 'pm_2' : 'pm_1'];
      if (how === 'turned off')
        await turnOffBusinessAutoRenew(db.db, { businessId: other, now: NOW });
      else if (how === 'its owner removed')
        await q(
          'UPDATE business_managers SET removed_at = now() WHERE business_id = $1',
          [other],
        );
      else
        await q(
          `UPDATE business_pro_auto_renew SET payment_method_reference = 'pm_new' WHERE business_id = $1`,
          [other],
        );
      return charge.call(this, input);
    };
    assert.deepEqual(await renew(plus(period.ends_at, -23 * HOUR)), {
      charged: 1,
      retried: 0,
    });
    assert.equal(fake.charges.length, 1);
    assert.equal((await purchases(q)).length, 1, 'nothing opened for it');
  });

test('switches are read again before each charge and each retry', async (t) => {
  const all = await setup(t);
  const { fake, month, renew, q } = all;
  const period = await month({ card: true });
  await secondBusiness(all);
  const at = plus(period.ends_at, -23 * HOUR);
  let reads = 0;
  await renew(at, { mayCharge: async () => ++reads === 1 });
  assert.equal(fake.charges.length, 1);
  assert.equal((await purchases(q)).length, 1);
  await q(
    `UPDATE pro_purchases SET status = 'UNKNOWN', provider_reference = NULL WHERE method = 'saved_card'`,
  );
  assert.deepEqual(
    await renew(plus(at, HOUR), { held: true, mayRetry: async () => false }),
    { charged: 0, retried: 0 },
  );
  assert.equal(fake.charges.length, 1);
});

test('a retry is not sent once auto-renew is turned off mid-sweep', async (t) => {
  const { db, biz, fake, month, renew } = await setup(t);
  fake.chargeAnswer = 'lost';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  const result = await renew(plus(at, HOUR), {
    mayRetry: async () => {
      await turnOffBusinessAutoRenew(db.db, {
        businessId: biz.businessId,
        now: at,
      });
      return true;
    },
  });
  assert.deepEqual(result, { charged: 0, retried: 0 });
  assert.equal(fake.charges.length, 1);
});

test('ticking auto-renew again keeps the working card and the same customer', async (t) => {
  const { db, biz, fake, month, buy, q } = await setup(t);
  // The partner has forgotten the key: a new customer each time it is asked.
  fake.createPlatformCustomer = async function (input) {
    this.customers.push(input);
    return { customerReference: `cust_${this.customers.length}` };
  };
  await month({ card: true });
  await buy({ autoRenew: fake, now: plus(NOW, DAY) });
  assert.equal(fake.customers.length, 1);
  assert.equal(fake.checkouts.at(-1).saveCard.customerReference, 'cust_1');
  // That checkout is abandoned: the card that worked still renews the business.
  assert.equal((await businessAutoRenewState(db.db, biz.businessId)).on, true);
  const [row] = await q(
    'SELECT payment_method_reference FROM business_pro_auto_renew',
  );
  assert.equal(row.payment_method_reference, 'pm_1');
});

test('a card working at another provider is kept until a new one is saved', async (t) => {
  const { db, biz, month, buy, fake, q } = await setup(t);
  await month({ card: true });
  await q(`UPDATE business_pro_auto_renew SET provider = 'mock'`);
  fake.createPlatformCustomer = async () => ({ customerReference: 'cust_new' });
  await buy({ autoRenew: fake, now: plus(NOW, DAY) });
  assert.equal((await businessAutoRenewState(db.db, biz.businessId)).on, true);
});

test('a charge left mid-way by a dead worker is asked again with its own key, never while it may still run', async (t) => {
  const { fake, month, renew, q } = await setup(t);
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  // As the worker left it when it died: opened, and no answer stored.
  await q(
    `UPDATE pro_purchases SET status = 'COLLECTING', provider_reference = NULL, last_checked_at = NULL
      WHERE method = 'saved_card'`,
  );
  await renew(plus(at, 29 * 60_000));
  assert.equal(fake.charges.length, 1);
  assert.deepEqual(await renew(plus(at, 31 * 60_000)), {
    charged: 0,
    retried: 1,
  });
  assert.equal(fake.charges[1].idempotencyKey, fake.charges[0].idempotencyKey);
  assert.equal((await purchases(q))[0].status, 'PENDING');
});

test('two sweeps at once ask again for a lost answer once', async (t) => {
  const { fake, month, renew } = await setup(t);
  fake.chargeAnswer = 'lost';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  await Promise.all([renew(plus(at, HOUR)), renew(plus(at, HOUR))]);
  assert.equal(fake.charges.length, 2);
});

for (const status of ['UNKNOWN', 'COLLECTING'])
  test(`a charge still ${status} after 23 hours is never retried: staff are told once and buying stays closed`, async (t) => {
    const { db, biz, fake, month, renew, buy, q } = await setup(t);
    fake.chargeAnswer = 'lost';
    const period = await month({ card: true });
    const at = plus(period.ends_at, -23 * HOUR);
    await renew(at);
    if (status === 'COLLECTING')
      await q(
        `UPDATE pro_purchases SET status = 'COLLECTING', last_checked_at = NULL WHERE method = 'saved_card'`,
      );
    fake.chargeAnswer = 'pending';
    await reconcile(db, fake, plus(at, 22 * HOUR));
    assert.equal((await q(LOST_ALERTS)).length, 0);
    const late = plus(at, 23 * HOUR);
    assert.deepEqual(await renew(late), { charged: 0, retried: 0 });
    await reconcile(db, fake, late);
    await reconcile(db, fake, plus(late, HOUR));
    assert.equal(fake.charges.length, 1);
    const alerts = await q(LOST_ALERTS);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].payload.businessId, biz.businessId);
    assert.equal((await purchases(q))[0].status, status);
    await assert.rejects(
      buy({ now: plus(late, HOUR) }),
      (error) => error.code === 'PRO_PURCHASE_OPEN',
    );
    // The partner's own event still counts when it comes.
    const [{ id }] = await purchases(q);
    const done = await confirmProCheckout(db.db, {
      purchaseId: id,
      verified: paid,
      now: plus(late, HOUR),
      sealing,
    });
    assert.equal(done.outcome, 'paid');
  });

test('staff are told of a lost charge even with auto-renew turned off since', async (t) => {
  const { db, biz, fake, month, renew, q } = await setup(t);
  fake.chargeAnswer = 'lost';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  await turnOffBusinessAutoRenew(db.db, {
    businessId: biz.businessId,
    now: at,
  });
  await reconcile(db, fake, plus(at, DAY));
  assert.equal((await q(LOST_ALERTS)).length, 1);
});

test('a repeated or late "card saved" event never turns auto-renew back on; ticking it again does', async (t) => {
  const { db, biz, fake, month, buy, confirm } = await setup(t);
  await month({ card: true });
  const saved = (now, pm = 'pm_1') =>
    recordBusinessSavedCard(db.db, {
      provider: 'bachs',
      customerReference: fake.checkouts.at(-1).saveCard.customerReference,
      paymentMethodReference: pm,
      now,
    });
  await turnOffBusinessAutoRenew(db.db, {
    businessId: biz.businessId,
    now: plus(NOW, HOUR),
  });
  assert.equal(await saved(plus(NOW, 2 * HOUR)), null);
  assert.equal((await businessAutoRenewState(db.db, biz.businessId)).on, false);
  const again = await buy({ autoRenew: fake, now: plus(NOW, 3 * HOUR) });
  await confirm(again.purchaseId, paid, plus(NOW, 4 * HOUR));
  assert.equal(await saved(plus(NOW, 4 * HOUR), 'pm_2'), biz.businessId);
  assert.equal((await businessAutoRenewState(db.db, biz.businessId)).on, true);
});

test('one customer for a page and a business: the card goes to the purchase that ticked it', async (t) => {
  const { db, biz, fake, buy, confirm, q } = await setup(t);
  fake.createPlatformCustomer = async () => ({ customerReference: 'cust_1' });
  // Ada's own page once asked for a customer, and never paid with auto-renew.
  await prepareProAutoRenew(db.db, {
    profileId: DEMO_PROFILES[0].id,
    provider: fake,
    providerName: 'bachs',
  });
  const bought = await buy({ autoRenew: fake });
  await confirm(bought.purchaseId);
  const saved = {
    provider: 'bachs',
    customerReference: 'cust_1',
    paymentMethodReference: 'pm_1',
    now: NOW,
  };
  assert.equal(await recordSavedCard(db.db, saved), null);
  assert.equal(await recordBusinessSavedCard(db.db, saved), biz.businessId);
  assert.equal(
    (await q('SELECT 1 FROM pro_auto_renew WHERE enabled')).length,
    0,
  );
});

/*
 * A renewal charge whose answer was lost is never sent again until the partner has been asked, by
 * TipMe's own reference, whether it has it.
 */
const LOOKED_UP = { providerReference: 'platform-charge:ch_found' };

/** One renewal sent and its answer lost; `dead`: the worker died before storing that. */
async function lostRenewal(t, { dead = false } = {}) {
  const all = await setup(t);
  const { fake, month, renew, q } = all;
  fake.chargeAnswer = 'lost';
  const period = await month({ card: true });
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  if (dead)
    await q(
      `UPDATE pro_purchases SET status = 'COLLECTING', last_checked_at = NULL WHERE method = 'saved_card'`,
    );
  fake.chargeAnswer = 'pending';
  // As the job runs it: with its usual two-minute rest between reads.
  const look = (now) =>
    reconcileProPurchases(all.db.db, {
      provider: fake,
      providerName: 'bachs',
      now,
      sealing,
    });
  return { ...all, at, look };
}

for (const dead of [false, true])
  test(`a ${dead ? 'charge left by a dead worker' : 'lost charge'} the partner has as paid is booked once and never sent again, even switched off`, async (t) => {
    const { db, biz, fake, renew, q, at, look } = await lostRenewal(t, {
      dead,
    });
    const [{ id }] = await purchases(q);
    fake.found = LOOKED_UP;
    fake.reads.set(LOOKED_UP.providerReference, paid);
    await renew(plus(at, HOUR));
    assert.equal(fake.charges.length, 1);
    await turnOffBusinessAutoRenew(db.db, {
      businessId: biz.businessId,
      now: at,
    });
    const first = await look(plus(at, HOUR));
    assert.equal(first.paid.length, 1);
    assert.equal(first.paid[0].businessId, biz.businessId);
    assert.deepEqual(fake.lookups.at(-1), { reference: id });
    await look(plus(at, 2 * HOUR));
    assert.equal((await purchases(q))[0].status, 'PAID');
    assert.equal(fake.charges.length, 1);
    assert.equal(
      (await q(`SELECT 1 FROM pro_periods WHERE purchase_id = $1`, [id]))
        .length,
      1,
    );
  });

test('a lost charge the partner has as failed is a normal decline: owners told once, never sent again', async (t) => {
  const { fake, renew, mails, q, at, look } = await lostRenewal(t);
  fake.found = LOOKED_UP;
  fake.reads.set(LOOKED_UP.providerReference, { ...paid, status: 'failed' });
  await look(plus(at, 5 * 60_000));
  const told = (await mails('business_pro_renewal_failed')).length;
  assert.ok(told > 0);
  await look(plus(at, HOUR));
  await renew(plus(at, HOUR));
  assert.equal((await purchases(q))[0].status, 'FAILED');
  assert.equal((await mails('business_pro_renewal_failed')).length, told);
  assert.equal(fake.charges.length, 1);
});

test('a lost charge still processing at the partner is waited for, then booked', async (t) => {
  const { fake, renew, q, at, look } = await lostRenewal(t);
  fake.found = LOOKED_UP;
  await look(plus(at, 5 * 60_000));
  assert.equal((await purchases(q))[0].status, 'PENDING');
  await renew(plus(at, 2 * HOUR));
  assert.equal(fake.charges.length, 1);
  fake.reads.set(LOOKED_UP.providerReference, paid);
  await look(plus(at, 3 * HOUR));
  assert.equal((await purchases(q))[0].status, 'PAID');
});

test('while the lookup fails, a lost charge is looked up again and never sent; staff hear at 23 hours', async (t) => {
  const { fake, renew, q, at, look } = await lostRenewal(t);
  fake.found = new Error('partner down');
  for (const hours of [1, 12, 22]) {
    await renew(plus(at, hours * HOUR));
    await look(plus(at, hours * HOUR));
  }
  assert.equal(fake.charges.length, 1);
  assert.equal(fake.lookups.length, 6);
  assert.equal((await q(LOST_ALERTS)).length, 0);
  await look(plus(at, 23 * HOUR));
  assert.equal((await q(LOST_ALERTS)).length, 1);
  assert.equal((await purchases(q))[0].status, 'UNKNOWN');
});

test('not found: sent again with the same key and reference only half an hour after it was last sent', async (t) => {
  const { fake, renew, at, look } = await lostRenewal(t);
  for (const minutes of [3, 9, 15, 21, 27, 29]) {
    await look(plus(at, minutes * 60_000));
    await renew(plus(at, minutes * 60_000));
  }
  assert.equal(fake.charges.length, 1);
  fake.lookups.length = 0;
  await renew(plus(at, 30 * 60_000));
  assert.equal(fake.lookups.length, 1);
  assert.equal(fake.charges.length, 2);
  assert.deepEqual(fake.charges[1], fake.charges[0]);
});

test('a partner that can’t be asked by reference is never sent the charge again', async (t) => {
  const { fake, renew, q, at, look } = await lostRenewal(t);
  fake.findSavedCardCharge = undefined;
  await renew(plus(at, HOUR));
  await look(plus(at, HOUR));
  assert.equal(fake.charges.length, 1);
  assert.equal((await purchases(q))[0].status, 'UNKNOWN');
});

test('two sweeps that both looked and found nothing send the charge once', async (t) => {
  const { fake, renew, at } = await lostRenewal(t);
  fake.chargeAnswer = 'lost';
  let both;
  const met = new Promise((resolve) => (both = resolve));
  fake.onLookup = () => {
    if (fake.lookups.length === 2) both();
    return met;
  };
  await Promise.all([renew(plus(at, HOUR)), renew(plus(at, HOUR))]);
  assert.equal(fake.lookups.length, 2);
  assert.equal(fake.charges.length, 2);
});

test('the card’s owner gone, or auto-renew switched off, during the lookup: nothing is sent', async (t) => {
  for (const how of ['owner', 'switch']) {
    const { fake, renew, q, at } = await lostRenewal(t);
    let on = true;
    fake.onLookup = async () => {
      if (how === 'switch') on = false;
      else
        await q(
          'UPDATE business_managers SET removed_at = now() WHERE user_id = $1',
          [ADA_USER],
        );
    };
    await renew(plus(at, HOUR), { mayRetry: async () => on });
    assert.equal(fake.lookups.length, 1, how);
    assert.equal(fake.charges.length, 1, how);
  }
});

/* Review of the lookup: overlapping sweeps, found but never settled, stuck charges, suspension. */

for (const off of [false, true])
  test(`a sweep that meets a renewal another sweep opened leaves it alone${off ? ', auto-renew turned off meanwhile' : ''}`, async (t) => {
    const { db, biz, fake, month, renew, q } = await setup(t);
    fake.chargeAnswer = 'lost';
    const period = await month({ card: true });
    const at = plus(period.ends_at, -23 * HOUR);
    const result = await renew(at, {
      mayCharge: async () => {
        // The due months are read. Another sweep opens this one and sends it, still waiting (or dead).
        await renew(at);
        await q(
          `UPDATE pro_purchases SET status = 'COLLECTING', last_checked_at = NULL WHERE method = 'saved_card'`,
        );
        if (off)
          await turnOffBusinessAutoRenew(db.db, {
            businessId: biz.businessId,
            now: at,
          });
        return true;
      },
    });
    assert.deepEqual(result, { charged: 0, retried: 0 });
    assert.equal(fake.charges.length, 1);
    assert.equal((await purchases(q))[0].status, 'COLLECTING');
  });

test('a lost charge found but never settled is put to staff once, at 23 hours', async (t) => {
  const { fake, q, at, look } = await lostRenewal(t);
  fake.found = LOOKED_UP;
  for (const hours of [1, 22]) await look(plus(at, hours * HOUR));
  assert.equal((await purchases(q))[0].status, 'PENDING');
  assert.equal((await q(LOST_ALERTS)).length, 0);
  for (const hours of [23, 24, 72]) await look(plus(at, hours * HOUR));
  assert.equal((await q(LOST_ALERTS)).length, 1);
});

/** Two businesses' renewals, both lost; `answer` is what a lookup of the older or newer says. */
async function twoLost(t, answer) {
  const all = await setup(t);
  const { fake, month, renew, q } = all;
  fake.chargeAnswer = 'lost';
  const period = await month({ card: true });
  await secondBusiness(all);
  const at = plus(period.ends_at, -23 * HOUR);
  await renew(at);
  assert.equal(fake.charges.length, 2);
  const [older, newer] = fake.charges.map((charge) => charge.reference);
  await q(
    `UPDATE pro_purchases SET created_at = created_at - interval '1 minute' WHERE id = $1`,
    [older],
  );
  fake.findSavedCardCharge = async function ({ reference }) {
    this.lookups.push({ reference });
    return answer(reference === older ? 'older' : 'newer');
  };
  return { ...all, at, older, newer };
}

test('a charge that can’t be found never holds up looking a newer one up', async (t) => {
  const { db, fake, q, at, newer } = await twoLost(t, (which) =>
    which === 'older' ? null : LOOKED_UP,
  );
  fake.reads.set(LOOKED_UP.providerReference, paid);
  for (const hours of [1, 2])
    await reconcileProPurchases(db.db, {
      provider: fake,
      providerName: 'bachs',
      now: plus(at, hours * HOUR),
      sealing,
      limit: 1,
    });
  assert.equal(
    (await q('SELECT status FROM pro_purchases WHERE id = $1', [newer]))[0]
      .status,
    'PAID',
  );
});

test('a charge whose lookup fails never holds up sending a newer one again', async (t) => {
  const { fake, renew, at, newer } = await twoLost(t, (which) => {
    if (which === 'older') throw new Error('partner down');
    return null;
  });
  for (const hours of [1, 2]) await renew(plus(at, hours * HOUR), { limit: 1 });
  assert.deepEqual(
    fake.charges.slice(2).map((charge) => charge.reference),
    [newer],
  );
});

test('a suspended business’s card is not charged again; verified again, it is', async (t) => {
  const { biz, fake, renew, q, at } = await lostRenewal(t);
  await q(
    `UPDATE businesses SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
    [biz.businessId],
  );
  assert.deepEqual(await renew(plus(at, HOUR)), { charged: 0, retried: 0 });
  assert.equal(fake.charges.length, 1);
  await q(
    `UPDATE businesses SET status = 'verified', suspended_at = NULL, suspended_reason = NULL WHERE id = $1`,
    [biz.businessId],
  );
  assert.deepEqual(await renew(plus(at, 2 * HOUR)), { charged: 0, retried: 1 });
});
