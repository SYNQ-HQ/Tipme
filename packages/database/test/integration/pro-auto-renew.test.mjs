import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  buyProByCheckout,
  confirmProCheckout,
  deleteAccount,
  DEMO_PROFILES,
  expireDuePeriods,
  mailSealing,
  myProState,
  openIssueFromEvent,
  prepareProAutoRenew,
  proAutoRenewState,
  reconcileProPurchases,
  recordSavedCard,
  renewProAutomatically,
  resolveIssue,
  sendProReminders,
  turnOffProAutoRenew,
} from '../../dist/index.js';
import { UncertainProviderOutcomeError } from '../../../payments/dist/index.js';
import {
  ADA,
  TOBI,
  atLaunchProPrice,
  proClockAfter,
  useDatabase,
} from './helpers.mjs';

/*
 * Paid Pro, plan Task 10 (ruling 9, behind PRO_AUTO_RENEW): opted into on a card checkout, the
 * saved naira card is charged off-session once, a day before the month ends. A refusal falls back to
 * the normal reminders and grace; nothing is tried again for that month. "Turn off auto-renew" is
 * always there. A pretend partner stands in: nothing here reaches the network.
 */
const sealing = mailSealing(Buffer.alloc(32, 9));
// A minute after the Pro price takes effect; set again after each reset (proClockAfter).
let NOW = proClockAfter(new Date());
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function setup(t) {
  const db = await useDatabase(t);
  await db.fresh();
  NOW = proClockAfter(await atLaunchProPrice(db));
  await db.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now()
       WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [ADA],
  );
  return db;
}

function partner() {
  const checkouts = [];
  const customers = [];
  const charges = [];
  const reads = new Map();
  return {
    checkouts,
    customers,
    charges,
    reads,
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
      customers.push(input);
      return { customerReference: 'cust_1' };
    },
    async initializePlatformCheckout(input) {
      checkouts.push(input);
      return {
        providerReference: `platform:cs_${input.purchaseId}`,
        checkoutUrl: `https://checkout.bachs.io/session/cs_${input.purchaseId}`,
        expiresAt: new Date(NOW.getTime() + 30 * 60_000),
      };
    },
    async chargeSavedCard(input) {
      charges.push(input);
      if (this.chargeAnswer === 'lost')
        throw new UncertainProviderOutcomeError(input.reference, 'lost');
      if (this.chargeAnswer === 'unusable') {
        const error = new Error('unusable');
        error.name = 'SavedCardRefusedError';
        throw error;
      }
      return {
        providerReference: `platform-charge:ch_${charges.length}`,
        status: this.chargeAnswer === 'declined' ? 'failed' : 'pending',
      };
    },
    async verifyTransaction(reference) {
      return (
        reads.get(reference) ?? {
          status: 'pending',
          amountMinor: 250000n,
          currency: 'NGN',
          feeMinor: 0n,
        }
      );
    },
  };
}

const q = (db, text, values = []) =>
  db.pool.query(text, values).then((result) => result.rows);
const planOf = async (db) =>
  (await q(db, `SELECT plan FROM profiles WHERE id = $1`, [ADA]))[0].plan;
const mails = (db, type) =>
  q(db, `SELECT dedupe_key FROM mail_messages WHERE type = $1`, [type]);

/** A month bought now by card with auto-renew ticked; the card saved as the partner reports it. */
async function optedIn(db, fake, { save = true } = {}) {
  const customerReference = await prepareProAutoRenew(db.db, {
    profileId: ADA,
    provider: fake,
    providerName: 'bachs',
  });
  const bought = await buyProByCheckout(db.db, {
    profileId: ADA,
    expectedAmountMinor: 250000n,
    idempotencyKey: randomUUID(),
    provider: fake,
    providerName: 'bachs',
    successUrl: 'https://usetipme.xyz/dashboard/settings',
    cancelUrl: 'https://usetipme.xyz/dashboard/settings',
    saveCard: { customerReference },
    now: NOW,
  });
  await confirmProCheckout(db.db, {
    purchaseId: bought.purchaseId,
    verified: {
      status: 'succeeded',
      amountMinor: 250000n,
      currency: 'NGN',
      feeMinor: 5000n,
      method: 'NGN_CARD',
      chargeReference: 'ch_first',
    },
    now: NOW,
    sealing,
  });
  if (save)
    await recordSavedCard(db.db, {
      provider: 'bachs',
      customerReference,
      paymentMethodReference: 'pm_1',
      now: NOW,
    });
  const [period] = await q(
    db,
    `SELECT id, ends_at, grace_ends_at FROM pro_periods WHERE purchase_id = $1`,
    [bought.purchaseId],
  );
  return { purchaseId: bought.purchaseId, period };
}
const renew = (db, fake, now) =>
  renewProAutomatically(db.db, {
    provider: fake,
    providerName: 'bachs',
    now,
    sealing,
  });

test('opt-in at purchase: a customer once, the checkout saves the card, the saved card turns auto-renew on', async (t) => {
  const db = await setup(t);
  const fake = partner();
  await optedIn(db, fake);
  assert.equal(fake.customers.length, 1);
  assert.equal(fake.customers[0].email, 'ada@example.com');
  assert.deepEqual(fake.checkouts[0].saveCard, { customerReference: 'cust_1' });
  const [row] = await q(db, `SELECT save_card FROM pro_purchases`);
  assert.equal(row.save_card, true);
  assert.deepEqual(await proAutoRenewState(db.db, ADA), {
    on: true,
    cardSaved: true,
  });
  // Asked again, the same customer is used.
  await prepareProAutoRenew(db.db, {
    profileId: ADA,
    provider: fake,
    providerName: 'bachs',
  });
  assert.equal(fake.customers.length, 1);
});

test('a saved card nobody opted into is ignored', async (t) => {
  const db = await setup(t);
  const found = await recordSavedCard(db.db, {
    provider: 'bachs',
    customerReference: 'cust_stranger',
    paymentMethodReference: 'pm_9',
    now: NOW,
  });
  assert.equal(found, null);
});

test('success extends: charged once a day before the end, with tipme-pro-<id>; the read-back queues the next month', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const endsAt = new Date(period.ends_at);
  // Not yet: two days before the end.
  await renew(db, fake, new Date(endsAt.getTime() - 2 * DAY));
  assert.equal(fake.charges.length, 0);
  const at = new Date(endsAt.getTime() - 23 * HOUR);
  await renew(db, fake, at);
  await renew(db, fake, new Date(at.getTime() + HOUR));
  assert.equal(fake.charges.length, 1);
  const [purchase] = await q(
    db,
    `SELECT id, method, status, renews_period_id FROM pro_purchases WHERE method = 'saved_card'`,
  );
  assert.equal(purchase.status, 'PENDING');
  assert.equal(purchase.renews_period_id, period.id);
  assert.equal(fake.charges[0].idempotencyKey, `tipme-pro-${purchase.id}`);
  assert.equal(fake.charges[0].customerReference, 'cust_1');
  assert.equal(fake.charges[0].paymentMethodReference, 'pm_1');
  assert.equal(fake.charges[0].amountMinor, 250000n);
  // Processing is not success: nothing is queued until the read-back says paid.
  assert.equal(
    (await q(db, `SELECT 1 FROM pro_periods WHERE status = 'SCHEDULED'`))
      .length,
    0,
  );
  fake.reads.set('platform-charge:ch_1', {
    status: 'succeeded',
    amountMinor: 250000n,
    currency: 'NGN',
    feeMinor: 5000n,
    method: 'NGN_CARD',
    chargeReference: 'ch_1',
  });
  await reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now: new Date(at.getTime() + 10 * 60_000),
    sealing,
    minAgeMs: 0,
  });
  const [next] = await q(
    db,
    `SELECT starts_at, status, paid_by FROM pro_periods WHERE status = 'SCHEDULED'`,
  );
  assert.equal(next.paid_by, 'saved_card');
  assert.equal(new Date(next.starts_at).getTime(), endsAt.getTime());
  assert.equal(
    (await mails(db, 'pro_receipt')).filter(
      (m) => m.dedupe_key === `pro_receipt.${purchase.id}`,
    ).length,
    1,
  );
});

test('failure falls back to grace: one renewal-failed mail, never tried again, the 1-day reminder still goes', async (t) => {
  const db = await setup(t);
  const fake = partner();
  fake.chargeAnswer = 'declined';
  const { period } = await optedIn(db, fake);
  const endsAt = new Date(period.ends_at);
  const at = new Date(endsAt.getTime() - 23 * HOUR);
  await renew(db, fake, at);
  await renew(db, fake, new Date(at.getTime() + 2 * HOUR));
  assert.equal(fake.charges.length, 1);
  assert.equal(
    (
      await q(
        db,
        `SELECT status FROM pro_purchases WHERE method = 'saved_card'`,
      )
    )[0].status,
    'FAILED',
  );
  assert.equal((await mails(db, 'pro_renewal_failed')).length, 1);
  // The plan says so too: the card won't be tried again for this month.
  assert.equal((await myProState(db.db, ADA, at)).renewalRefused, true);
  await sendProReminders(db.db, { now: at, sealing, autoRenewOn: true });
  assert.equal(
    (await mails(db, 'pro_renewal_reminder')).filter((m) =>
      m.dedupe_key.endsWith('.1d'),
    ).length,
    1,
  );
  // The month ends into grace as usual, and Pro stays on through it.
  await expireDuePeriods(db.db, {
    now: new Date(endsAt.getTime() + HOUR),
    sealing,
  });
  assert.equal(
    (
      await q(db, `SELECT status FROM pro_periods WHERE id = $1`, [period.id])
    )[0].status,
    'GRACE',
  );
  assert.equal(await planOf(db), 'pro');
});

test('a card that can’t be charged at all fails the renewal the same way', async (t) => {
  const db = await setup(t);
  const fake = partner();
  fake.chargeAnswer = 'unusable';
  const { period } = await optedIn(db, fake);
  await renew(
    db,
    fake,
    new Date(new Date(period.ends_at).getTime() - 23 * HOUR),
  );
  assert.equal((await mails(db, 'pro_renewal_failed')).length, 1);
  assert.equal(
    (
      await q(
        db,
        `SELECT status FROM pro_purchases WHERE method = 'saved_card'`,
      )
    )[0].status,
    'FAILED',
  );
});

test('while auto-renew is on, the 7-day reminder is skipped', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const at = new Date(new Date(period.ends_at).getTime() - 6 * DAY);
  await sendProReminders(db.db, { now: at, sealing, autoRenewOn: true });
  assert.equal((await mails(db, 'pro_renewal_reminder')).length, 0);
  // With the flag off, reminders go as before.
  await sendProReminders(db.db, { now: at, sealing, autoRenewOn: false });
  assert.equal((await mails(db, 'pro_renewal_reminder')).length, 1);
});

test('turn off: nothing is charged, the saved card is forgotten, and reminders come back', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  assert.deepEqual(
    await turnOffProAutoRenew(db.db, { profileId: ADA, now: NOW }),
    {
      on: false,
      cardSaved: false,
    },
  );
  await renew(
    db,
    fake,
    new Date(new Date(period.ends_at).getTime() - 23 * HOUR),
  );
  assert.equal(fake.charges.length, 0);
  await sendProReminders(db.db, {
    now: new Date(new Date(period.ends_at).getTime() - 6 * DAY),
    sealing,
    autoRenewOn: true,
  });
  assert.equal((await mails(db, 'pro_renewal_reminder')).length, 1);
});

test('no charge without a saved card, or when the next month is already queued', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake, { save: false });
  const at = new Date(new Date(period.ends_at).getTime() - 23 * HOUR);
  await renew(db, fake, at);
  assert.equal(fake.charges.length, 0);
  await recordSavedCard(db.db, {
    provider: 'bachs',
    customerReference: 'cust_1',
    paymentMethodReference: 'pm_1',
    now: NOW,
  });
  await q(
    db,
    `INSERT INTO pro_periods (id, profile_id, starts_at, ends_at, grace_ends_at, status, paid_by, amount_minor, currency)
     VALUES (gen_random_uuid(), $1, $2, $2::timestamptz + interval '30 days', $2::timestamptz + interval '33 days', 'SCHEDULED', 'card', 250000, 'NGN')`,
    [ADA, period.ends_at],
  );
  await renew(db, fake, at);
  assert.equal(fake.charges.length, 0);
});

test('no card is charged for a month while a payment is under review', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const byHand = await buyProByCheckout(db.db, {
    profileId: ADA,
    expectedAmountMinor: 250000n,
    idempotencyKey: randomUUID(),
    provider: fake,
    providerName: 'bachs',
    successUrl: 'https://usetipme.xyz/dashboard/settings',
    cancelUrl: 'https://usetipme.xyz/dashboard/settings',
    now: NOW,
  });
  const { outcome } = await confirmProCheckout(db.db, {
    purchaseId: byHand.purchaseId,
    verified: {
      status: 'succeeded',
      amountMinor: 200000n,
      currency: 'NGN',
      feeMinor: 5000n,
      method: 'NGN_CARD',
      chargeReference: 'ch_short',
    },
    now: NOW,
    sealing,
  });
  assert.equal(outcome, 'review');
  const at = new Date(new Date(period.ends_at).getTime() - 23 * HOUR);
  await renew(db, fake, at);
  assert.equal(fake.charges.length, 0);
  // Staff settle it: the month is renewed on the next run, once.
  const [event] = await q(
    db,
    `SELECT event_type, dedupe_key, payload FROM outbox_events
      WHERE event_type = 'pro.amount_mismatch'`,
  );
  await openIssueFromEvent(db.db, {
    eventType: event.event_type,
    dedupeKey: event.dedupe_key,
    payload: event.payload,
  });
  await renew(db, fake, at);
  assert.equal(fake.charges.length, 0);
  const [issue] = await q(db, `SELECT id FROM issues WHERE status = 'open'`);
  await resolveIssue(db.db, {
    issueId: issue.id,
    staffUserId: DEMO_PROFILES[1].userId,
    reason: 'Sent back at the partner',
    outcome: 'resolved_by_provider',
  });
  await renew(db, fake, at);
  await renew(db, fake, at);
  assert.equal(fake.charges.length, 1);
});

test('a lost charge answer is asked again only with the same key; the month is charged once', async (t) => {
  const db = await setup(t);
  const fake = partner();
  fake.chargeAnswer = 'lost';
  const { period } = await optedIn(db, fake);
  const at = new Date(new Date(period.ends_at).getTime() - 23 * HOUR);
  await renew(db, fake, at);
  const [purchase] = await q(
    db,
    `SELECT id, status FROM pro_purchases WHERE method = 'saved_card'`,
  );
  assert.equal(purchase.status, 'UNKNOWN');
  fake.chargeAnswer = 'pending';
  await renew(db, fake, new Date(at.getTime() + 30 * 60_000));
  assert.equal(fake.charges.length, 2);
  assert.equal(fake.charges[1].idempotencyKey, fake.charges[0].idempotencyKey);
  assert.equal(
    (
      await q(db, `SELECT status FROM pro_purchases WHERE id = $1`, [
        purchase.id,
      ])
    )[0].status,
    'PENDING',
  );
  assert.equal(
    (await q(db, `SELECT 1 FROM pro_purchases WHERE method = 'saved_card'`))
      .length,
    1,
  );
});

/*
 * Live payments hold (spec 2026-12-14): while held, no renewal charge starts; the months that fell
 * due wait, and are renewed once it is back on, never failed or lost. A lost answer for a charge
 * already sent is still asked again (with the same key): a payment already started.
 */
const renewWith = (db, fake, now, hold) =>
  renewProAutomatically(db.db, {
    provider: fake,
    providerName: 'bachs',
    now,
    sealing,
    ...hold,
  });
const paidRead = (fake, reference) =>
  fake.reads.set(reference, {
    status: 'succeeded',
    amountMinor: 250000n,
    currency: 'NGN',
    feeMinor: 5000n,
    method: 'NGN_CARD',
    chargeReference: reference,
  });

test('held: a month in its last day is not charged, nothing is opened, and no failure is sent', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const at = new Date(new Date(period.ends_at).getTime() - 23 * HOUR);
  assert.deepEqual(await renewWith(db, fake, at, { held: true }), {
    charged: 0,
    retried: 0,
  });
  assert.equal(fake.charges.length, 0);
  assert.equal(
    (await q(db, `SELECT 1 FROM pro_purchases WHERE method = 'saved_card'`))
      .length,
    0,
  );
  assert.equal((await mails(db, 'pro_renewal_failed')).length, 0);
  assert.equal((await proAutoRenewState(db.db, ADA)).on, true);
});

test('held: a lost answer for a charge already sent is still asked again, with the same key', async (t) => {
  const db = await setup(t);
  const fake = partner();
  fake.chargeAnswer = 'lost';
  const { period } = await optedIn(db, fake);
  const at = new Date(new Date(period.ends_at).getTime() - 23 * HOUR);
  await renew(db, fake, at);
  fake.chargeAnswer = 'pending';
  const result = await renewWith(
    db,
    fake,
    new Date(at.getTime() + 30 * 60_000),
    {
      held: true,
    },
  );
  assert.deepEqual(result, { charged: 0, retried: 1 });
  assert.equal(fake.charges.length, 2);
  assert.equal(fake.charges[1].idempotencyKey, fake.charges[0].idempotencyKey);
});

test('after a hold: a month whose last day fell in it is renewed in its grace, once, from where it ended', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const endsAt = new Date(period.ends_at);
  // Held from two days before the end until a day after it: the whole last day passes held.
  const hold = {
    from: new Date(endsAt.getTime() - 2 * DAY),
    to: new Date(endsAt.getTime() + DAY),
  };
  await renewWith(db, fake, new Date(endsAt.getTime() - 23 * HOUR), {
    held: true,
  });
  await expireDuePeriods(db.db, {
    now: new Date(endsAt.getTime() + HOUR),
    sealing,
  });
  assert.equal(
    (
      await q(db, `SELECT status FROM pro_periods WHERE id = $1`, [period.id])
    )[0].status,
    'GRACE',
  );
  // Without the hold's history the month is past its last day and nothing would charge it.
  const back = new Date(hold.to.getTime() + 15 * 60_000);
  assert.deepEqual(await renewWith(db, fake, back, {}), {
    charged: 0,
    retried: 0,
  });
  assert.deepEqual(await renewWith(db, fake, back, { holds: [hold] }), {
    charged: 1,
    retried: 0,
  });
  assert.deepEqual(
    await renewWith(db, fake, new Date(back.getTime() + HOUR), {
      holds: [hold],
    }),
    { charged: 0, retried: 0 },
    'once per month',
  );
  assert.equal(fake.charges.length, 1);
  const [purchase] = await q(
    db,
    `SELECT id, renews_period_id FROM pro_purchases WHERE method = 'saved_card'`,
  );
  assert.equal(purchase.renews_period_id, period.id);
  paidRead(fake, 'platform-charge:ch_1');
  await reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now: new Date(back.getTime() + 10 * 60_000),
    sealing,
    minAgeMs: 0,
  });
  const [next] = await q(
    db,
    `SELECT starts_at, paid_by FROM pro_periods WHERE purchase_id = (
       SELECT id FROM pro_purchases WHERE method = 'saved_card')`,
  );
  assert.equal(next.paid_by, 'saved_card');
  // Paid in grace: the new month takes over from the old one's end, with no gap.
  assert.equal(new Date(next.starts_at).getTime(), endsAt.getTime());
  assert.equal(await planOf(db), 'pro');
});

test('after a hold: a month that ended outside it, or was replaced since, is not charged', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const endsAt = new Date(period.ends_at);
  // A hold that began after the month's last day: the sweep had its chance and it is not caught up.
  const later = {
    from: new Date(endsAt.getTime() + HOUR),
    to: new Date(endsAt.getTime() + DAY),
  };
  await expireDuePeriods(db.db, {
    now: new Date(endsAt.getTime() + HOUR),
    sealing,
  });
  const back = new Date(later.to.getTime() + 15 * 60_000);
  assert.deepEqual(await renewWith(db, fake, back, { holds: [later] }), {
    charged: 0,
    retried: 0,
  });
  // A hold over its last day, but the person paid for a month by hand since: nothing to renew.
  const byHand = await buyProByCheckout(db.db, {
    profileId: ADA,
    expectedAmountMinor: 250000n,
    idempotencyKey: randomUUID(),
    provider: fake,
    providerName: 'bachs',
    successUrl: 'https://usetipme.xyz/dashboard/settings',
    cancelUrl: 'https://usetipme.xyz/dashboard/settings',
    now: back,
  });
  await confirmProCheckout(db.db, {
    purchaseId: byHand.purchaseId,
    verified: {
      status: 'succeeded',
      amountMinor: 250000n,
      currency: 'NGN',
      feeMinor: 5000n,
      method: 'NGN_CARD',
      chargeReference: 'ch_by_hand',
    },
    now: back,
    sealing,
  });
  const over = {
    from: new Date(endsAt.getTime() - 2 * DAY),
    to: new Date(endsAt.getTime() + DAY),
  };
  assert.deepEqual(
    await renewWith(db, fake, new Date(back.getTime() + HOUR), {
      holds: [over],
    }),
    { charged: 0, retried: 0 },
  );
  assert.equal(fake.charges.length, 0);
});

// Coordinator ruling (review item 3): only a month still in its grace when the hold lifts is
// renewed. One whose grace ended during the hold lapses as today, and is never charged later.
test('after a hold longer than the grace: the ended month lapses and is never charged', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const endsAt = new Date(period.ends_at);
  const graceEndsAt = new Date(period.grace_ends_at);
  const hold = {
    from: new Date(endsAt.getTime() - 2 * DAY),
    to: new Date(graceEndsAt.getTime() + DAY),
  };
  await expireDuePeriods(db.db, {
    now: new Date(endsAt.getTime() + HOUR),
    sealing,
  });
  await expireDuePeriods(db.db, {
    now: new Date(graceEndsAt.getTime() + HOUR),
    sealing,
  });
  assert.equal(await planOf(db), 'free');
  const back = new Date(hold.to.getTime() + 15 * 60_000);
  assert.deepEqual(await renewWith(db, fake, back, { holds: [hold] }), {
    charged: 0,
    retried: 0,
  });
  assert.equal(fake.charges.length, 0);
  assert.equal(
    (await q(db, `SELECT 1 FROM pro_purchases WHERE method = 'saved_card'`))
      .length,
    0,
  );
  assert.equal(await planOf(db), 'free');
});

test('after a hold: a month in grace when it lifts is renewed; the same month once grace has passed is not', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const endsAt = new Date(period.ends_at);
  const graceEndsAt = new Date(period.grace_ends_at);
  const hold = {
    from: new Date(endsAt.getTime() - 2 * DAY),
    to: new Date(graceEndsAt.getTime() - DAY),
  };
  await expireDuePeriods(db.db, {
    now: new Date(endsAt.getTime() + HOUR),
    sealing,
  });
  // The sweep first runs after grace ended (the worker was down, say): too late, nothing charged.
  const late = new Date(graceEndsAt.getTime() + HOUR);
  assert.deepEqual(await renewWith(db, fake, late, { holds: [hold] }), {
    charged: 0,
    retried: 0,
  });
  // Still in grace: renewed once.
  const back = new Date(hold.to.getTime() + 15 * 60_000);
  assert.deepEqual(await renewWith(db, fake, back, { holds: [hold] }), {
    charged: 1,
    retried: 0,
  });
  assert.equal(fake.charges.length, 1);
});

// ---- Review of PR #564: the same gaps as Business Pro's ----

const lostAlerts = (db) =>
  q(
    db,
    `SELECT payload FROM outbox_events WHERE event_type = 'pro.charge_unknown'`,
  );
const DAY_BEFORE = (period) =>
  new Date(new Date(period.ends_at).getTime() - 23 * HOUR);
const later = (at, ms) => new Date(at.getTime() + ms);

test('turned off, or its card replaced, between reading the page and charging it: nothing is charged', async (t) => {
  for (const how of ['off', 'card']) {
    const db = await setup(t);
    const fake = partner();
    const { period } = await optedIn(db, fake);
    const result = await renewWith(db, fake, DAY_BEFORE(period), {
      mayCharge: async () => {
        if (how === 'off')
          await turnOffProAutoRenew(db.db, { profileId: ADA, now: NOW });
        else
          await q(
            db,
            `UPDATE pro_auto_renew SET payment_method_reference = 'pm_new'`,
          );
        return true;
      },
    });
    assert.deepEqual(result, { charged: 0, retried: 0 }, how);
    assert.equal(fake.charges.length, 0, how);
    assert.equal(
      (await q(db, `SELECT 1 FROM pro_purchases WHERE method = 'saved_card'`))
        .length,
      0,
      how,
    );
  }
});

// 27 Dec 2026: closing an account left auto-renew on, and the card was charged for another month.
const closeAda = async (db, now = NOW) => {
  const [{ user_id: userId }] = await q(
    db,
    `SELECT user_id FROM profiles WHERE id = $1`,
    [ADA],
  );
  await deleteAccount(db.db, { userId, sealing, now });
};

test('closing the account forgets the saved card, and nothing is charged', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  await closeAda(db);
  assert.deepEqual(await q(db, `SELECT 1 FROM pro_auto_renew`), []);
  // The partner's "card saved" event, sent again or late, brings nothing back.
  await recordSavedCard(db.db, {
    provider: 'bachs',
    customerReference: 'cust_1',
    paymentMethodReference: 'pm_1',
    now: NOW,
  });
  assert.deepEqual(await renew(db, fake, DAY_BEFORE(period)), {
    charged: 0,
    retried: 0,
  });
  assert.equal(fake.charges.length, 0);
});

test('an account closed while its card was still kept is never charged', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  await q(db, `UPDATE profiles SET page_state = 'deleted' WHERE id = $1`, [
    ADA,
  ]);
  assert.deepEqual(await renew(db, fake, DAY_BEFORE(period)), {
    charged: 0,
    retried: 0,
  });
  assert.equal(fake.charges.length, 0);
});

test('closed between reading the page and charging it: nothing is charged', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const result = await renewWith(db, fake, DAY_BEFORE(period), {
    mayCharge: async () => {
      await closeAda(db);
      return true;
    },
  });
  assert.deepEqual(result, { charged: 0, retried: 0 });
  assert.equal(fake.charges.length, 0);
});

test('a lost charge is not sent again once the account is closed', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  fake.chargeAnswer = 'lost';
  const at = DAY_BEFORE(period);
  await renew(db, fake, at);
  assert.equal(fake.charges.length, 1);
  // Closing waits for that charge now; an account closed before it did is still never charged.
  await assert.rejects(closeAda(db, at), { code: 'PRO_PAYMENT_IN_PROGRESS' });
  await q(db, `UPDATE profiles SET page_state = 'deleted' WHERE id = $1`, [
    ADA,
  ]);
  await renew(db, fake, new Date(at.getTime() + HOUR));
  assert.equal(fake.charges.length, 1);
});

test('switches gone off mid-sweep stop the next charge and the next retry', async (t) => {
  const db = await setup(t);
  const fake = partner();
  fake.chargeAnswer = 'lost';
  const { period } = await optedIn(db, fake);
  const at = DAY_BEFORE(period);
  await renewWith(db, fake, at, { mayCharge: async () => false });
  assert.equal(fake.charges.length, 0);
  await renew(db, fake, at);
  await renewWith(db, fake, later(at, HOUR), { mayRetry: async () => false });
  assert.equal(fake.charges.length, 1);
});

test('a charge left mid-way by a dead worker is looked up, then sent again with its own key after half an hour', async (t) => {
  const db = await setup(t);
  const fake = partner();
  const { period } = await optedIn(db, fake);
  const at = DAY_BEFORE(period);
  await renew(db, fake, at);
  await q(
    db,
    `UPDATE pro_purchases SET status = 'COLLECTING', provider_reference = NULL, last_checked_at = NULL
      WHERE method = 'saved_card'`,
  );
  await renew(db, fake, later(at, 29 * 60_000));
  assert.equal(fake.charges.length, 1);
  await renew(db, fake, later(at, 31 * 60_000));
  assert.equal(fake.charges.length, 2);
  assert.equal(fake.charges[1].idempotencyKey, fake.charges[0].idempotencyKey);
});

test('a lost charge is given up at 23 hours: no retry, one alert for staff, the purchase stays open', async (t) => {
  const db = await setup(t);
  const fake = partner();
  fake.chargeAnswer = 'lost';
  const { period } = await optedIn(db, fake);
  const at = DAY_BEFORE(period);
  await renew(db, fake, at);
  await renew(db, fake, later(at, 23 * HOUR));
  assert.equal(fake.charges.length, 1);
  for (const hours of [22, 23, 24])
    await reconcileProPurchases(db.db, {
      provider: fake,
      providerName: 'bachs',
      now: later(at, hours * HOUR),
      sealing,
      minAgeMs: 0,
    });
  const alerts = await lostAlerts(db);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].payload.profileId, ADA);
  const [row] = await q(
    db,
    `SELECT status FROM pro_purchases WHERE method = 'saved_card'`,
  );
  assert.equal(row.status, 'UNKNOWN');
});

test('a repeated "card saved" event after turning off leaves auto-renew off', async (t) => {
  const db = await setup(t);
  await optedIn(db, partner());
  await turnOffProAutoRenew(db.db, { profileId: ADA, now: later(NOW, HOUR) });
  assert.equal(
    await recordSavedCard(db.db, {
      provider: 'bachs',
      customerReference: 'cust_1',
      paymentMethodReference: 'pm_1',
      now: later(NOW, 2 * HOUR),
    }),
    null,
  );
  assert.deepEqual(await proAutoRenewState(db.db, ADA), {
    on: false,
    cardSaved: false,
  });
});

/*
 * A renewal charge whose answer was lost is never sent again until the partner has been asked, by
 * TipMe's own reference, whether it has it.
 */
const LOOKED_UP = { providerReference: 'platform-charge:ch_found' };
const lookAndSettle = (db, fake, now) =>
  reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now,
    sealing,
  });
const renewal = async (db) =>
  (
    await q(
      db,
      `SELECT id, status, provider_reference FROM pro_purchases WHERE method = 'saved_card'`,
    )
  )[0];
const nextMonths = (db) =>
  q(db, `SELECT 1 FROM pro_periods WHERE status = 'SCHEDULED'`);

/** One renewal sent and its answer lost; `dead`: the worker died before storing that. */
async function lostRenewal(t, { dead = false } = {}) {
  const db = await setup(t);
  const fake = partner();
  fake.chargeAnswer = 'lost';
  const { period } = await optedIn(db, fake);
  const at = DAY_BEFORE(period);
  await renew(db, fake, at);
  if (dead)
    await q(
      db,
      `UPDATE pro_purchases SET status = 'COLLECTING', last_checked_at = NULL WHERE method = 'saved_card'`,
    );
  fake.chargeAnswer = 'pending';
  return { db, fake, at };
}

for (const dead of [false, true])
  test(`a ${dead ? 'charge left by a dead worker' : 'lost charge'} the partner has as paid is booked once and never sent again, even switched off`, async (t) => {
    const { db, fake, at } = await lostRenewal(t, { dead });
    const { id } = await renewal(db);
    fake.found = LOOKED_UP;
    paidRead(fake, LOOKED_UP.providerReference);
    // The sweep sees it is there and leaves it alone.
    await renew(db, fake, later(at, HOUR));
    assert.equal(fake.charges.length, 1);
    await turnOffProAutoRenew(db.db, { profileId: ADA, now: later(at, HOUR) });
    const first = await lookAndSettle(db, fake, later(at, HOUR));
    assert.equal(first.paid.length, 1);
    assert.deepEqual(fake.lookups.at(-1), { reference: id });
    await lookAndSettle(db, fake, later(at, 2 * HOUR));
    await renew(db, fake, later(at, 2 * HOUR));
    assert.equal((await renewal(db)).status, 'PAID');
    assert.equal(fake.charges.length, 1);
    assert.equal((await nextMonths(db)).length, 1);
    assert.equal(
      (await mails(db, 'pro_receipt')).filter(
        (m) => m.dedupe_key === `pro_receipt.${id}`,
      ).length,
      1,
    );
  });

test('a lost charge the partner has as failed is a normal decline: one mail, never sent again', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  fake.found = LOOKED_UP;
  fake.reads.set(LOOKED_UP.providerReference, {
    status: 'failed',
    amountMinor: 0n,
    currency: 'NGN',
    feeMinor: 0n,
  });
  await lookAndSettle(db, fake, later(at, 5 * 60_000));
  await lookAndSettle(db, fake, later(at, HOUR));
  await renew(db, fake, later(at, HOUR));
  assert.equal((await renewal(db)).status, 'FAILED');
  assert.equal((await mails(db, 'pro_renewal_failed')).length, 1);
  assert.equal(fake.charges.length, 1);
});

test('a lost charge still processing at the partner is waited for, then booked', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  fake.found = LOOKED_UP;
  await lookAndSettle(db, fake, later(at, 5 * 60_000));
  const row = await renewal(db);
  assert.equal(row.status, 'PENDING');
  assert.equal(row.provider_reference, LOOKED_UP.providerReference);
  await renew(db, fake, later(at, 2 * HOUR));
  assert.equal(fake.charges.length, 1);
  paidRead(fake, LOOKED_UP.providerReference);
  await lookAndSettle(db, fake, later(at, 3 * HOUR));
  assert.equal((await renewal(db)).status, 'PAID');
});

test('while the lookup fails, a lost charge is looked up again and never sent; staff hear at 23 hours', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  fake.found = new Error('partner down');
  for (const hours of [1, 12, 22]) {
    await renew(db, fake, later(at, hours * HOUR));
    await lookAndSettle(db, fake, later(at, hours * HOUR));
  }
  assert.equal(fake.charges.length, 1);
  assert.equal(fake.lookups.length, 6);
  assert.equal((await renewal(db)).status, 'UNKNOWN');
  assert.equal((await lostAlerts(db)).length, 0);
  await lookAndSettle(db, fake, later(at, 23 * HOUR));
  assert.equal((await lostAlerts(db)).length, 1);
});

test('not found: sent again with the same key and reference only half an hour after it was last sent', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  // Looking it up every few minutes neither sends it nor puts the half hour off.
  for (const minutes of [3, 9, 15, 21, 27, 29]) {
    await lookAndSettle(db, fake, later(at, minutes * 60_000));
    await renew(db, fake, later(at, minutes * 60_000));
  }
  assert.equal(fake.charges.length, 1);
  fake.lookups.length = 0;
  await renew(db, fake, later(at, 30 * 60_000));
  assert.equal(fake.lookups.length, 1);
  assert.equal(fake.charges.length, 2);
  assert.deepEqual(fake.charges[1], fake.charges[0]);
});

test('a partner that can’t be asked by reference is never sent the charge again', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  fake.findSavedCardCharge = undefined;
  await renew(db, fake, later(at, HOUR));
  await lookAndSettle(db, fake, later(at, HOUR));
  assert.equal(fake.charges.length, 1);
  assert.equal((await renewal(db)).status, 'UNKNOWN');
});

test('two sweeps that both looked and found nothing send the charge once', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  fake.chargeAnswer = 'lost';
  let both;
  const met = new Promise((resolve) => (both = resolve));
  fake.onLookup = () => {
    if (fake.lookups.length === 2) both();
    return met;
  };
  await Promise.all([
    renew(db, fake, later(at, HOUR)),
    renew(db, fake, later(at, HOUR)),
  ]);
  assert.equal(fake.lookups.length, 2);
  assert.equal(fake.charges.length, 2);
});

test('an old "not found" is worth nothing once another sweep has sent the charge since', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  fake.chargeAnswer = 'lost';
  fake.onLookup = async () => {
    fake.onLookup = null;
    await renew(db, fake, later(at, HOUR));
  };
  // This sweep stalls in its lookup while the other sends, and goes on an hour later.
  await renewWith(db, fake, later(at, HOUR), {
    clock: () => later(at, 2 * HOUR),
  });
  assert.equal(fake.charges.length, 2);
});

test('switches gone off during the lookup stop the resend', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  let on = true;
  fake.onLookup = async () => (on = false);
  await renewWith(db, fake, later(at, HOUR), { mayRetry: async () => on });
  assert.equal(fake.lookups.length, 1);
  assert.equal(fake.charges.length, 1);
});

test('found only after 23 hours: booked, and staff are not called for it', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  fake.found = LOOKED_UP;
  paidRead(fake, LOOKED_UP.providerReference);
  await lookAndSettle(db, fake, later(at, 24 * HOUR));
  assert.equal((await renewal(db)).status, 'PAID');
  assert.equal((await lostAlerts(db)).length, 0);
});

/* Review of the lookup: overlapping sweeps, found but never settled, and one stuck charge. */

for (const off of [false, true])
  test(`a sweep that meets a renewal another sweep opened leaves it alone${off ? ', auto-renew turned off meanwhile' : ''}`, async (t) => {
    const db = await setup(t);
    const fake = partner();
    fake.chargeAnswer = 'lost';
    const { period } = await optedIn(db, fake);
    const at = DAY_BEFORE(period);
    const result = await renewWith(db, fake, at, {
      mayCharge: async () => {
        // The due months are read. Another sweep opens this one and sends it, still waiting (or dead).
        await renew(db, fake, at);
        await q(
          db,
          `UPDATE pro_purchases SET status = 'COLLECTING', last_checked_at = NULL WHERE method = 'saved_card'`,
        );
        if (off) await turnOffProAutoRenew(db.db, { profileId: ADA, now: at });
        return true;
      },
    });
    assert.deepEqual(result, { charged: 0, retried: 0 });
    assert.equal(fake.charges.length, 1);
    assert.equal((await renewal(db)).status, 'COLLECTING');
  });

for (const how of ['lost, then found', 'answered at once'])
  test(`a renewal ${how} but never settled is put to staff once, at 23 hours`, async (t) => {
    const db = await setup(t);
    const fake = partner();
    if (how === 'lost, then found') fake.chargeAnswer = 'lost';
    fake.found = LOOKED_UP;
    const { period } = await optedIn(db, fake);
    const at = DAY_BEFORE(period);
    await renew(db, fake, at);
    for (const hours of [1, 22])
      await lookAndSettle(db, fake, later(at, hours * HOUR));
    assert.equal((await renewal(db)).status, 'PENDING');
    assert.equal((await lostAlerts(db)).length, 0);
    for (const hours of [23, 24, 72])
      await lookAndSettle(db, fake, later(at, hours * HOUR));
    assert.equal((await lostAlerts(db)).length, 1);
    assert.equal(fake.charges.length, 1);
  });

test('a charge that can’t be found never holds up reading a newer payment', async (t) => {
  const { db, fake, at } = await lostRenewal(t);
  const bought = await buyProByCheckout(db.db, {
    profileId: TOBI,
    expectedAmountMinor: 250000n,
    idempotencyKey: randomUUID(),
    provider: fake,
    providerName: 'bachs',
    successUrl: 'https://usetipme.xyz/dashboard/settings',
    cancelUrl: 'https://usetipme.xyz/dashboard/settings',
    now: later(at, HOUR),
  });
  paidRead(fake, `platform:cs_${bought.purchaseId}`);
  const { paid } = await reconcileProPurchases(db.db, {
    provider: fake,
    providerName: 'bachs',
    now: later(at, 2 * HOUR),
    sealing,
    limit: 1,
  });
  assert.equal(paid.length, 1);
  assert.equal(paid[0].profileId, TOBI);
  assert.equal(fake.lookups.length, 1, 'the lost one is still looked up');
});
