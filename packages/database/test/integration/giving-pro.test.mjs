import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  askProRefund,
  buyGivingPro,
  confirmProCheckout,
  currentProPrice,
  DEMO_PROFILES,
  expireDuePeriods,
  givingProState,
  mailSealing,
  openIssueFromEvent,
  proRefundFacts,
  reconcileProPurchases,
  recomputeOrganisationPlan,
  resolveIssue,
  sendProReminders,
  setProPrice,
  startOrganisationPaidPeriod,
} from '../../dist/index.js';
import { seedAdmin, seedOrganisation } from './giving-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

// TipMe Giving, Task 13 (spec §7, §7.1): Giving Pro's price, the owner's card checkout, the months
// with the giving settings' grace, and the reminders. It reuses personal Pro's purchases and months
// with the organisation as their subject. There is no default price (O3): with none, it isn't for
// sale and the payment partner is never asked.

const sealing = mailSealing(Buffer.alloc(32, 13));
const DAY = 86_400_000;
const addDays = (date, days) => new Date(date.getTime() + days * DAY);
const PRICE = 700_000n; // ₦7,000
const REASON = 'Giving Pro price test';
const STAFF = DEMO_PROFILES[0].userId;

const codeOrMessage = async (promise) => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return `${error.message} ${error.constraint ?? ''}`;
  }
};

const codeOf = async (promise) => {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error.code;
  }
};

/** A pretend partner that records every checkout it is asked for. */
function fakeCheckout(name = 'mock') {
  const calls = [];
  return {
    calls,
    name,
    provider: {
      async initializePlatformCheckout(input) {
        calls.push(input);
        return {
          providerReference: `mock_pro_${input.purchaseId}`,
          checkoutUrl: `/mock-checkout/mock_pro_${input.purchaseId}`,
          expiresAt: new Date(Date.now() + 30 * 60_000),
        };
      },
      async verifyTransaction() {
        return {
          status: 'pending',
          amountMinor: 0n,
          currency: 'NGN',
          feeMinor: 0n,
        };
      },
    },
  };
}

const URLS = {
  successUrl: 'https://web.test/dashboard/giving#plan',
  cancelUrl: 'https://web.test/dashboard/giving#plan',
};

async function emailUser(pool, userId, email) {
  await pool.query(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [userId, email],
  );
}

const setGivingPrice = (db, amountMinor, now = new Date()) =>
  db.transaction((tx) =>
    setProPrice(tx, {
      amountMinor,
      plan: 'giving',
      staffUserId: STAFF,
      approvedBy: null,
      reason: REASON,
      now,
    }),
  );

test('Giving Pro', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;
  const q = (text, values = []) =>
    pool.query(text, values).then((result) => result.rows);
  const readOrg = async (id) =>
    (
      await q(
        `SELECT plan, pro_lapsed_at FROM giving_organisations WHERE id = $1`,
        [id],
      )
    )[0];
  const mails = (type) =>
    q(
      `SELECT dedupe_key, user_id FROM mail_messages WHERE type = $1 ORDER BY dedupe_key`,
      [type],
    );

  await t.test(
    'with no giving price it is not for sale, and the partner is never asked',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      assert.equal(await currentProPrice(db, new Date(), 'giving'), null);
      const state = await givingProState(db, org.ownerId, org.organisationId);
      assert.equal(state.plan, 'free');
      // TODO(O3): the price is a staff setting with no default.
      assert.equal(state.priceMinor, null);
      assert.equal(state.period, null);
      assert.equal(state.lapsedAt, null);
      const checkout = fakeCheckout();
      assert.equal(
        await codeOf(
          buyGivingPro(
            db,
            org.ownerId,
            org.organisationId,
            {
              method: 'card',
              expectedAmountMinor: PRICE,
              idempotencyKey: randomUUID(),
            },
            checkout,
            URLS,
          ),
        ),
        'GIVING_PRO_NOT_FOR_SALE',
      );
      assert.equal(checkout.calls.length, 0);
      assert.equal((await q(`SELECT 1 FROM pro_purchases`)).length, 0);
    },
  );

  await t.test(
    'personal, business and giving prices move separately',
    async () => {
      await database.fresh();
      const now = new Date();
      const personal = (await currentProPrice(db, now)).amountMinor;
      const business = (await currentProPrice(db, now, 'business')).amountMinor;
      const set = await setGivingPrice(db, PRICE, now);
      assert.equal((await currentProPrice(db, now)).amountMinor, personal);
      assert.equal(
        (await currentProPrice(db, now, 'business')).amountMinor,
        business,
      );
      const giving = await currentProPrice(db, now, 'giving');
      assert.equal(giving.amountMinor, PRICE);
      assert.equal(giving.plan, 'giving');
      const audit = await q(
        `SELECT action FROM audit_events WHERE subject_id = $1`,
        [set.id],
      );
      assert.deepEqual(
        audit.map((row) => row.action),
        ['giving_pro.price_changed'],
      );
      // A personal change leaves the giving price where it was.
      await db.transaction((tx) =>
        setProPrice(tx, {
          amountMinor: 650_000n,
          staffUserId: STAFF,
          approvedBy: null,
          reason: REASON,
          now: new Date(now.getTime() + 1),
        }),
      );
      assert.equal(
        (await currentProPrice(db, new Date(now.getTime() + 2), 'giving'))
          .amountMinor,
        PRICE,
      );
    },
  );

  await t.test(
    'while a payment is under review no second one can be started, until staff settle it',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool);
      await emailUser(pool, org.ownerId, 'owner.review@example.com');
      const checkout = fakeCheckout();
      const buy = () =>
        buyGivingPro(
          db,
          org.ownerId,
          org.organisationId,
          {
            method: 'card',
            expectedAmountMinor: PRICE,
            idempotencyKey: randomUUID(),
          },
          checkout,
          URLS,
        );
      const bought = await buy();
      const { outcome } = await confirmProCheckout(db, {
        purchaseId: bought.purchaseId,
        verified: {
          status: 'succeeded',
          amountMinor: PRICE - 100n,
          currency: 'NGN',
          feeMinor: 10_500n,
        },
        now: new Date(),
        sealing,
      });
      assert.equal(outcome, 'review');
      assert.equal(await codeOf(buy()), 'PRO_PAYMENT_IN_REVIEW');
      const [event] = await q(
        `SELECT event_type, dedupe_key, payload FROM outbox_events
          WHERE event_type = 'pro.amount_mismatch'`,
      );
      await openIssueFromEvent(db, {
        eventType: event.event_type,
        dedupeKey: event.dedupe_key,
        payload: event.payload,
      });
      assert.equal(await codeOf(buy()), 'PRO_PAYMENT_IN_REVIEW');
      assert.equal(checkout.calls.length, 1);
      const [issue] = await q(`SELECT id FROM issues WHERE status = 'open'`);
      await resolveIssue(db, {
        issueId: issue.id,
        staffUserId: STAFF,
        reason: 'Sent back at the partner',
        outcome: 'resolved_by_provider',
      });
      assert.equal((await buy()).status, 'PENDING');
    },
  );

  await t.test(
    'the owner buys by card; the confirmed payment starts a month with 14 days of grace',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool);
      await emailUser(pool, org.ownerId, 'owner.t13@example.com');
      const page = (
        await q(`SELECT plan FROM profiles WHERE id = $1`, [ADA])
      )[0].plan;
      const before = await givingProState(db, org.ownerId, org.organisationId);
      assert.equal(before.priceMinor, String(PRICE));
      const checkout = fakeCheckout();
      const idempotencyKey = randomUUID();
      const buy = () =>
        buyGivingPro(
          db,
          org.ownerId,
          org.organisationId,
          { method: 'card', expectedAmountMinor: PRICE, idempotencyKey },
          checkout,
          URLS,
        );
      const bought = await buy();
      assert.equal(bought.status, 'PENDING');
      assert.equal(bought.amountMinor, PRICE);
      assert.match(bought.checkoutUrl, /^\/mock-checkout\//);
      assert.equal(checkout.calls.length, 1);
      assert.equal(checkout.calls[0].amountMinor, PRICE);
      assert.equal(checkout.calls[0].successUrl, URLS.successUrl);
      // The same key is the same purchase, with no second partner call.
      assert.equal((await buy()).purchaseId, bought.purchaseId);
      assert.equal(checkout.calls.length, 1);
      const [row] = await q(
        `SELECT organisation_id, profile_id, business_id, bought_by, method FROM pro_purchases WHERE id = $1`,
        [bought.purchaseId],
      );
      assert.deepEqual(row, {
        organisation_id: org.organisationId,
        profile_id: null,
        business_id: null,
        bought_by: org.ownerId,
        method: 'card',
      });
      const open = await givingProState(db, org.ownerId, org.organisationId);
      assert.equal(open.openPurchase.purchaseId, bought.purchaseId);

      const now = new Date();
      const confirm = () =>
        confirmProCheckout(db, {
          purchaseId: bought.purchaseId,
          verified: {
            status: 'succeeded',
            amountMinor: PRICE,
            currency: 'NGN',
            feeMinor: 10_500n,
          },
          now,
          sealing,
        });
      const first = await confirm();
      assert.equal(first.outcome, 'paid');
      assert.equal(first.profileId, null);
      assert.equal(first.businessId, null);
      assert.equal(first.organisationId, org.organisationId);
      assert.equal(first.planChanged, true);
      assert.equal((await confirm()).outcome, 'already');
      const [period] = await q(
        `SELECT organisation_id, profile_id, business_id, ends_at, grace_ends_at, status
           FROM pro_periods WHERE purchase_id = $1`,
        [bought.purchaseId],
      );
      assert.equal(period.organisation_id, org.organisationId);
      assert.equal(period.profile_id, null);
      assert.equal(period.status, 'ACTIVE');
      assert.equal(
        period.grace_ends_at.getTime() - period.ends_at.getTime(),
        14 * DAY,
      );
      assert.equal((await readOrg(org.organisationId)).plan, 'pro');
      // The owner's own page is untouched.
      assert.equal(
        (await q(`SELECT plan FROM profiles WHERE id = $1`, [ADA]))[0].plan,
        page,
      );
      const postings = await q(
        `SELECT count(*)::int AS n FROM ledger_transactions WHERE operation_key = $1`,
        [`pro.${bought.purchaseId}`],
      );
      assert.equal(postings[0].n, 1);
      const receipts = await mails('giving_pro_receipt');
      assert.deepEqual(receipts, [
        {
          dedupe_key: `giving_pro_receipt.${bought.purchaseId}`,
          user_id: org.ownerId,
        },
      ]);
      const after = await givingProState(db, org.ownerId, org.organisationId);
      assert.equal(after.plan, 'pro');
      assert.equal(after.period.status, 'ACTIVE');
      assert.equal(
        after.period.endsAt.toISOString(),
        period.ends_at.toISOString(),
      );
      assert.equal(after.openPurchase, null);
    },
  );

  await t.test(
    'only the owner may buy or read it; anyone else reads as an unknown organisation',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool, { plan: 'free' });
      const hq = await seedAdmin(pool, org.organisationId, 'hq_admin');
      const finance = await seedAdmin(pool, org.organisationId, 'finance');
      const other = await seedOrganisation(pool);
      const checkout = fakeCheckout();
      for (const userId of [hq, finance, other.ownerId]) {
        assert.equal(
          await codeOf(
            buyGivingPro(
              db,
              userId,
              org.organisationId,
              {
                method: 'card',
                expectedAmountMinor: PRICE,
                idempotencyKey: randomUUID(),
              },
              checkout,
              URLS,
            ),
          ),
          'NOT_A_GIVING_ADMIN',
        );
        assert.equal(
          await codeOf(givingProState(db, userId, org.organisationId)),
          'NOT_A_GIVING_ADMIN',
        );
      }
      assert.equal(checkout.calls.length, 0);
    },
  );

  await t.test(
    'an unverified organisation cannot buy yet; a changed price is refused',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const pending = await seedOrganisation(pool, { status: 'pending' });
      const checkout = fakeCheckout();
      const input = (expectedAmountMinor) => ({
        method: 'card',
        expectedAmountMinor,
        idempotencyKey: randomUUID(),
      });
      assert.equal(
        await codeOf(
          buyGivingPro(
            db,
            pending.ownerId,
            pending.organisationId,
            input(PRICE),
            checkout,
            URLS,
          ),
        ),
        'GIVING_NOT_VERIFIED',
      );
      const org = await seedOrganisation(pool);
      assert.equal(
        await codeOf(
          buyGivingPro(
            db,
            org.ownerId,
            org.organisationId,
            input(500_000n),
            checkout,
            URLS,
          ),
        ),
        'PRO_PRICE_CHANGED',
      );
      assert.equal(checkout.calls.length, 0);
    },
  );

  await t.test(
    'grace follows the giving settings in force when the month starts',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      await q(
        `INSERT INTO giving_settings (id, grace_days, required_documents, effective_from, reason)
         VALUES (gen_random_uuid(), 10, '{}', now() - interval '1 minute', 'Test grace')`,
      );
      const started = await db.transaction((tx) =>
        startOrganisationPaidPeriod(tx, {
          organisationId: org.organisationId,
          purchaseId: randomUUID(),
          paidBy: 'card',
          amountMinor: PRICE,
          now: new Date(),
        }),
      );
      const [period] = await q(
        `SELECT ends_at, grace_ends_at FROM pro_periods WHERE organisation_id = $1`,
        [org.organisationId],
      );
      assert.equal(
        period.grace_ends_at.getTime() - period.ends_at.getTime(),
        10 * DAY,
      );
      assert.equal(started.planChanged, true);
      assert.equal((await readOrg(org.organisationId)).plan, 'pro');
    },
  );

  await t.test(
    'grace keeps Pro and mails the owner once; after it the organisation is free and told once',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      await emailUser(pool, org.ownerId, 'owner.grace@example.com');
      const hq = await seedAdmin(pool, org.organisationId, 'hq_admin');
      await emailUser(pool, hq, 'hq.grace@example.com');
      const now = new Date();
      await db.transaction((tx) =>
        startOrganisationPaidPeriod(tx, {
          organisationId: org.organisationId,
          purchaseId: randomUUID(),
          paidBy: 'card',
          amountMinor: PRICE,
          now,
        }),
      );
      const [{ id: periodId, ends_at: endsAt, grace_ends_at: graceEndsAt }] =
        await q(
          `SELECT id, ends_at, grace_ends_at FROM pro_periods WHERE organisation_id = $1`,
          [org.organisationId],
        );
      const inGrace = addDays(endsAt, 1);
      for (let i = 0; i < 2; i += 1) {
        const swept = await expireDuePeriods(db, {
          now: inGrace,
          sealing,
          givingOn: true,
        });
        assert.deepEqual(swept.organisationChanges, []);
      }
      assert.equal((await readOrg(org.organisationId)).plan, 'pro');
      const state = await givingProState(
        db,
        org.ownerId,
        org.organisationId,
        inGrace,
      );
      assert.equal(state.period.status, 'GRACE');
      // Had the next month been paid early, that month is the one it is in.
      const nextId = randomUUID();
      await q(
        `INSERT INTO pro_periods (id, organisation_id, starts_at, ends_at, grace_ends_at, status, paid_by,
             amount_minor, currency)
           SELECT $1, organisation_id, ends_at, ends_at + interval '31 days',
             ends_at + interval '45 days', 'SCHEDULED', paid_by, amount_minor, currency
             FROM pro_periods WHERE id = $2`,
        [nextId, periodId],
      );
      const paidAhead = await givingProState(
        db,
        org.ownerId,
        org.organisationId,
        inGrace,
      );
      assert.equal(paidAhead.period.status, 'ACTIVE');
      assert.equal(
        paidAhead.period.startsAt.toISOString(),
        endsAt.toISOString(),
      );
      assert.equal(paidAhead.next, null);
      await q(`DELETE FROM pro_periods WHERE id = $1`, [nextId]);
      assert.deepEqual(await mails('giving_pro_grace_started'), [
        {
          dedupe_key: `giving_pro_grace_started.${periodId}`,
          user_id: org.ownerId,
        },
      ]);
      const after = new Date(graceEndsAt.getTime() + 60_000);
      const swept = await expireDuePeriods(db, {
        now: after,
        sealing,
        givingOn: true,
      });
      // Task 14: the slug too, for the caller to revalidate the giving page after commit.
      const [{ slug }] = await q(
        `SELECT slug FROM giving_organisations WHERE id = $1`,
        [org.organisationId],
      );
      assert.deepEqual(swept.organisationChanges, [
        { organisationId: org.organisationId, plan: 'free', slug },
      ]);
      await expireDuePeriods(db, {
        now: addDays(after, 1),
        sealing,
        givingOn: true,
      });
      const row = await readOrg(org.organisationId);
      assert.equal(row.plan, 'free');
      assert.equal(row.pro_lapsed_at.toISOString(), after.toISOString());
      assert.deepEqual(await mails('giving_pro_ended'), [
        { dedupe_key: `giving_pro_ended.${periodId}`, user_id: org.ownerId },
      ]);
      const lapsed = await givingProState(
        db,
        org.ownerId,
        org.organisationId,
        after,
      );
      assert.equal(lapsed.period, null);
      assert.equal(lapsed.lapsedAt.toISOString(), after.toISOString());
    },
  );

  await t.test(
    'reminders go 7 days and 1 day before the end, once each, to the owner only',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool);
      await emailUser(pool, org.ownerId, 'owner.remind@example.com');
      const hq = await seedAdmin(pool, org.organisationId, 'hq_admin');
      await emailUser(pool, hq, 'hq.remind@example.com');
      await db.transaction((tx) =>
        startOrganisationPaidPeriod(tx, {
          organisationId: org.organisationId,
          purchaseId: randomUUID(),
          paidBy: 'card',
          amountMinor: PRICE,
          now: new Date(),
        }),
      );
      const [{ id: periodId, ends_at: endsAt }] = await q(
        `SELECT id, ends_at FROM pro_periods WHERE organisation_id = $1`,
        [org.organisationId],
      );
      const remind = (at) =>
        sendProReminders(db, { now: at, sealing, givingOn: true });
      await remind(addDays(endsAt, -10));
      assert.deepEqual(await mails('giving_pro_reminder'), []);
      await remind(addDays(endsAt, -6.5));
      await remind(addDays(endsAt, -6));
      await remind(new Date(endsAt.getTime() - DAY / 2));
      await remind(new Date(endsAt.getTime() - DAY / 4));
      assert.deepEqual(await mails('giving_pro_reminder'), [
        {
          dedupe_key: `giving_pro_reminder.${periodId}.1d`,
          user_id: org.ownerId,
        },
        {
          dedupe_key: `giving_pro_reminder.${periodId}.7d`,
          user_id: org.ownerId,
        },
      ]);
      // A page's reminders are their own type: none went to this organisation's people.
      assert.deepEqual(
        (await q(`SELECT user_id FROM mail_messages WHERE user_id = $1`, [hq]))
          .length,
        0,
      );
    },
  );

  await t.test('no reminder while the next month is already paid', async () => {
    await database.fresh();
    const org = await seedOrganisation(pool);
    await emailUser(pool, org.ownerId, 'owner.queued@example.com');
    const now = new Date();
    const start = (at) =>
      db.transaction((tx) =>
        startOrganisationPaidPeriod(tx, {
          organisationId: org.organisationId,
          purchaseId: randomUUID(),
          paidBy: 'card',
          amountMinor: PRICE,
          now: at,
        }),
      );
    await start(now);
    await start(addDays(now, 1)); // queued from the first month's end
    const [{ ends_at: endsAt }] = await q(
      `SELECT ends_at FROM pro_periods WHERE organisation_id = $1 AND status = 'ACTIVE'`,
      [org.organisationId],
    );
    await sendProReminders(db, {
      now: addDays(endsAt, -3),
      sealing,
      givingOn: true,
    });
    assert.deepEqual(await mails('giving_pro_reminder'), []);
  });

  await t.test(
    'the tables take exactly one owner; an organisation purchase names who paid, one open at a time',
    async () => {
      await database.fresh();
      const [{ id: priceId }] = await q(
        `SELECT id FROM pro_prices WHERE plan = 'business' LIMIT 1`,
      );
      const org = await seedOrganisation(pool);
      const purchase = ({
        organisationId = org.organisationId,
        profileId = null,
        boughtBy = org.ownerId,
      }) =>
        q(
          `INSERT INTO pro_purchases (id, profile_id, organisation_id, bought_by, method, price_id,
             amount_minor, currency, status, idempotency_key, fingerprint)
           VALUES (gen_random_uuid(), $1, $2, $3, 'card', $4, 700000, 'NGN', 'PENDING', gen_random_uuid()::text, 'fp')`,
          [profileId, organisationId, boughtBy, priceId],
        );
      const refused = async (promise, pattern) =>
        assert.match(await codeOrMessage(promise), pattern);
      await refused(purchase({ boughtBy: null }), /pro_purchases_bought_by/);
      await refused(purchase({ profileId: ADA }), /pro_purchases_owner/);
      await purchase({});
      await refused(purchase({}), /pro_purchases_organisation_one_open/);
      const period = (profileId, status = 'ACTIVE', startsAt = new Date()) =>
        q(
          `INSERT INTO pro_periods (id, profile_id, organisation_id, starts_at, ends_at, grace_ends_at,
             status, paid_by, amount_minor, currency)
           VALUES (gen_random_uuid(), $1, $2, $3, $3::timestamptz + interval '30 days',
             $3::timestamptz + interval '44 days', $4, 'card', 700000, 'NGN')`,
          [profileId, org.organisationId, startsAt, status],
        );
      await refused(period(ADA), /pro_periods_owner/);
      await period(null, 'SCHEDULED');
      await refused(
        period(null, 'SCHEDULED', addDays(new Date(), 40)),
        /pro_periods_organisation_one_scheduled/,
      );
      await refused(
        q(
          `INSERT INTO pro_prices (id, amount_minor, currency, effective_from, plan, reason)
           VALUES (gen_random_uuid(), 100000, 'NGN', now(), 'gold', 'x')`,
        ),
        /pro_prices_plan/,
      );
    },
  );

  await t.test(
    'fix 1 (G-R40): with the real partner wired, even its sandbox, it is not for sale and the partner is never asked',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool);
      // bachs-sandbox and bachs-live both record their provider as 'bachs'.
      const checkout = fakeCheckout('bachs');
      assert.equal(
        await codeOf(
          buyGivingPro(
            db,
            org.ownerId,
            org.organisationId,
            {
              method: 'card',
              expectedAmountMinor: PRICE,
              idempotencyKey: randomUUID(),
            },
            checkout,
            URLS,
          ),
        ),
        'GIVING_PRO_NOT_FOR_SALE',
      );
      assert.equal(checkout.calls.length, 0);
      assert.equal((await q(`SELECT 1 FROM pro_purchases`)).length, 0);
    },
  );

  await t.test(
    'fix 1 (M4): with the giving switch off, the sweeps leave organisations alone and mail no owner',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool);
      await emailUser(pool, org.ownerId, 'owner.off@example.com');
      await db.transaction((tx) =>
        startOrganisationPaidPeriod(tx, {
          organisationId: org.organisationId,
          purchaseId: randomUUID(),
          paidBy: 'card',
          amountMinor: PRICE,
          now: new Date(),
        }),
      );
      const [{ ends_at: endsAt, grace_ends_at: graceEndsAt }] = await q(
        `SELECT ends_at, grace_ends_at FROM pro_periods WHERE organisation_id = $1`,
        [org.organisationId],
      );
      await sendProReminders(db, { now: addDays(endsAt, -3), sealing });
      await expireDuePeriods(db, { now: addDays(endsAt, 1), sealing });
      const swept = await expireDuePeriods(db, {
        now: addDays(graceEndsAt, 1),
        sealing,
      });
      assert.deepEqual(swept.organisationChanges, []);
      const sent = await q(
        `SELECT type FROM mail_messages WHERE type LIKE 'giving_pro_%'`,
      );
      assert.deepEqual(sent, []);
      assert.equal((await readOrg(org.organisationId)).plan, 'pro');
    },
  );

  await t.test(
    'fix 1 (M6): reconciliation re-asks for a lost organisation checkout with the Giving plan as its return',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool);
      const failing = fakeCheckout();
      failing.provider.initializePlatformCheckout = async () => {
        throw new Error('socket hang up');
      };
      const bought = await buyGivingPro(
        db,
        org.ownerId,
        org.organisationId,
        {
          method: 'card',
          expectedAmountMinor: PRICE,
          idempotencyKey: randomUUID(),
        },
        failing,
        URLS,
      );
      assert.equal(bought.status, 'UNKNOWN');
      const checkout = fakeCheckout();
      await reconcileProPurchases(db, {
        provider: checkout.provider,
        providerName: 'mock',
        now: new Date(Date.now() + 10 * 60_000),
        sealing,
        successUrl: 'https://web.test/dashboard/settings#plan',
        cancelUrl: 'https://web.test/dashboard/settings#plan',
      });
      assert.equal(checkout.calls.length, 1);
      const plan = `https://web.test/dashboard/giving?org=${org.organisationId}#plan`;
      assert.equal(checkout.calls[0].successUrl, plan);
      assert.equal(checkout.calls[0].cancelUrl, plan);
    },
  );

  await t.test(
    'recomputeOrganisationPlan with no months leaves an organisation free',
    async () => {
      await database.fresh();
      const org = await seedOrganisation(pool);
      const result = await db.transaction((tx) =>
        recomputeOrganisationPlan(tx, org.organisationId, new Date()),
      );
      assert.deepEqual(result, { plan: 'free', changed: false });
    },
  );

  await t.test(
    'final review A (M2): a paid Giving Pro card month is refused a refund (TODO(giving-live))',
    async () => {
      await database.fresh();
      await setGivingPrice(db, PRICE);
      const org = await seedOrganisation(pool);
      const bought = await buyGivingPro(
        db,
        org.ownerId,
        org.organisationId,
        {
          method: 'card',
          expectedAmountMinor: PRICE,
          idempotencyKey: randomUUID(),
        },
        fakeCheckout(),
        URLS,
      );
      const now = new Date();
      assert.equal(
        (
          await confirmProCheckout(db, {
            purchaseId: bought.purchaseId,
            verified: {
              status: 'succeeded',
              amountMinor: PRICE,
              currency: 'NGN',
              feeMinor: 10_500n,
            },
            now,
            sealing,
          })
        ).outcome,
        'paid',
      );
      // Everything else a refund needs is there: a card payment, within 14 days, with its charge.
      await q(`UPDATE pro_purchases SET charge_reference = $2 WHERE id = $1`, [
        bought.purchaseId,
        `charge_${bought.purchaseId}`,
      ]);
      const facts = await proRefundFacts(db, bought.purchaseId, now);
      assert.equal(facts.refundable, false);
      assert.equal(facts.refusal, 'not_a_page');
      assert.equal(
        await codeOf(
          db.transaction((tx) =>
            askProRefund(tx, {
              purchaseId: bought.purchaseId,
              staffUserId: STAFF,
              approvedBy: null,
              reason: REASON,
              now,
            }),
          ),
        ),
        'PRO_REFUND_REFUSED',
      );
      assert.equal(
        (await q(`SELECT count(*)::int AS n FROM pro_refunds`))[0].n,
        0,
      );
      assert.equal((await readOrg(org.organisationId)).plan, 'pro');
    },
  );
});
