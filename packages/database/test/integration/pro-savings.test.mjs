import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { lastTwelveWeeks } from '@tipme/domain';
import {
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  grantFeeFreeTips,
  lagosDay,
  markAttemptInitiated,
  proSavings,
  recordProviderEvent,
  reverseTip,
} from '../../dist/index.js';
import {
  seedAgreement,
  seedBusiness,
  seedMember,
} from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// What Pro kept, or would have kept, in the last 12 weeks (owner, 13 Dec 2026): confirmed tips of
// the page, in Lagos weeks, from what each quote recorded. A tip priced under a deal is left out and
// counted as left out; a tip priced on the other plan is simply not part of the number.
const [ADA, TOBI] = DEMO_PROFILES;
const lagos = (iso) => new Date(`${iso}+01:00`);
const HOUR = 3_600_000;

function makeTip(db, { onTip } = {}) {
  return async (
    tipMinor,
    at,
    { pendingOnly = false, handle = 'ada', businessMemberId } = {},
  ) => {
    const quote = await createQuote(db, {
      handle,
      tipMinor,
      currency: 'NGN',
      now: new Date(at.getTime() - 60_000),
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      now: new Date(at.getTime() - 60_000),
      ...(businessMemberId ? { businessMemberId } : {}),
    });
    await onTip?.(intent.tipId, quote);
    const reference = `mock_pay_${randomUUID()}`;
    await markAttemptInitiated(db, {
      attemptId: intent.attemptId,
      provider: 'mock',
      providerReference: reference,
    });
    await recordProviderEvent(db, {
      provider: 'mock',
      providerEventId: `evt_${randomUUID()}`,
      eventType: pendingOnly ? 'payment.pending' : 'payment.succeeded',
      attemptId: intent.attemptId,
      providerReference: reference,
      amountMinor: tipMinor,
      currency: 'NGN',
      providerFeeMinor: quote.breakdown.providerFeeMinor,
      signatureVerified: true,
      payload: {},
      now: at,
    });
    makeTip.last = intent.tipId;
    return quote.feePolicyVersion;
  };
}

const setPlan = (database, plan) =>
  database.pool.query('UPDATE profiles SET plan = $2 WHERE id = $1', [
    ADA.id,
    plan,
  ]);

/**
 * A newer plan-rate row in force from now (rates are history: a new row, never an edit). Returns the
 * moment it comes into force, on the database's clock: a read must use a time from that same clock
 * (see `inForce`), because Node's clock can be a few milliseconds behind Postgres's.
 */
const newRates = async (database, freeBps, proBps) => {
  const { rows } = await database.pool.query(
    `INSERT INTO plan_fee_rates (id, free_bps, pro_bps, effective_from, reason, created_at)
     VALUES (gen_random_uuid(), $1, $2, clock_timestamp(), 'Test: new rates', clock_timestamp())
     RETURNING effective_from`,
    [freeBps, proBps],
  );
  return rows[0].effective_from;
};

/** A read time at which rates that came into force at `effectiveFrom` are in force (a Date has whole ms). */
const inForce = (effectiveFrom) => new Date(effectiveFrom.getTime() + 1);

test('Pro: the Free rate in force at each tip, less the fee taken; deals left out', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const now = new Date();
  const window = lastTwelveWeeks(lagosDay(now));
  await setPlan(database, 'pro');
  const tip = makeTip(db);

  // At Free 5% / Pro 3% (the reset's seed): ₦10,000 saves ₦200.
  assert.equal(
    await tip(1_000_000n, new Date(now.getTime() - 48 * HOUR)),
    'v3-pro-300bps',
  );
  // The first Lagos minutes of the window count; the last minutes before it do not.
  await tip(500_000n, lagos(`${window.from}T00:10:00`));
  const dayBefore = new Date(
    Date.parse(`${window.from}T00:00:00Z`) - 86_400_000,
  )
    .toISOString()
    .slice(0, 10);
  await tip(900_000n, lagos(`${dayBefore}T23:50:00`));
  // Still being confirmed: never counted.
  await tip(700_000n, new Date(now.getTime() - 3 * HOUR), {
    pendingOnly: true,
  });
  // Free goes to 7% (Pro stays 3%): a later Pro tip compares with 7%. ₦20,000 saves ₦800.
  await newRates(database, 700, 300);
  await tip(2_000_000n, new Date(now.getTime() - 24 * HOUR));
  // A staff deal of 2% on this page: not Pro's doing, left out.
  await database.pool.query(
    'UPDATE profiles SET custom_fee_bps = 200 WHERE id = $1',
    [ADA.id],
  );
  assert.match(
    await tip(1_000_000n, new Date(now.getTime() - 2 * HOUR)),
    /-custom-200$/,
  );

  const savings = await proSavings(db, {
    profileId: ADA.id,
    basis: 'pro',
    now,
  });
  assert.deepEqual(savings, {
    basis: 'pro',
    // 20_000 + (25_000 − 15_000) + (140_000 − 60_000)
    savedMinor: 110_000n,
    counted: 3,
    leftOut: 1,
    from: window.from,
    to: window.to,
  });
});

test('Free: the fee taken less what today’s Pro rate takes; Pro-priced tips are not counted', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const now = new Date();
  const tip = makeTip(db);

  assert.equal(
    await tip(1_000_000n, new Date(now.getTime() - 72 * HOUR)),
    'v3-free-500bps',
  );
  await tip(300_000n, new Date(now.getTime() - 50 * HOUR));
  // A tip while the page was on Pro: priced on Pro, not part of "on Pro you'd have kept".
  await setPlan(database, 'pro');
  await tip(1_000_000n, new Date(now.getTime() - 40 * HOUR));
  await setPlan(database, 'free');
  // Pro is 2.5% today: every Free tip is compared with that.
  const ratesFrom = await newRates(database, 500, 250);

  // Read at a time after the new rates are in force, taken from the database's clock that dated them.
  const savings = await proSavings(db, {
    profileId: ADA.id,
    basis: 'free',
    now: inForce(ratesFrom),
  });
  assert.equal(savings.basis, 'free');
  // (50_000 − 25_000) + (15_000 − 7_500)
  assert.equal(savings.savedMinor, 32_500n);
  assert.equal(savings.counted, 2);
  assert.equal(savings.leftOut, 0);
});

test('no tips: nothing saved, nothing counted', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const savings = await proSavings(database.db, {
    profileId: ADA.id,
    basis: 'free',
    now: new Date(),
  });
  assert.equal(savings.savedMinor, 0n);
  assert.equal(savings.counted, 0);
  assert.equal(savings.leftOut, 0);
});

test('the basis is the plan the caller read: the same tips under the other plan are not counted', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const now = new Date();
  // A Free-priced tip; asked as Pro it is the other plan's, so nothing counts.
  await makeTip(db)(1_000_000n, new Date(now.getTime() - 5 * HOUR));
  const asPro = await proSavings(db, { profileId: ADA.id, basis: 'pro', now });
  assert.equal(asPro.basis, 'pro');
  assert.equal(asPro.counted, 0);
  assert.equal(asPro.savedMinor, 0n);
});

test('only this page’s own tips: another page’s and a team tip are not counted; a fee-free tip is left out', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const now = new Date();
  const tip = makeTip(db);
  await tip(1_000_000n, new Date(now.getTime() - 6 * HOUR));
  // Tobi's tip: another page.
  await tip(2_000_000n, new Date(now.getTime() - 5 * HOUR), {
    handle: 'tobi',
  });
  // A team tip at a business location: it names the location, never Ada's page.
  const { locations } = await seedBusiness(database);
  const quoteId = randomUUID();
  const intentId = randomUUID();
  await database.pool.query(
    `INSERT INTO tip_quotes (id, team_location_id, currency, tip_minor, platform_fee_minor,
       provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version, expires_at)
     VALUES ($1, $2, 'NGN', 1000000, 35000, 15000, 1000000, 950000, 'v3-free-500bps', now() + interval '1 hour')`,
    [quoteId, locations[0].id],
  );
  await database.pool.query(
    `INSERT INTO payment_intents (id, quote_id, team_location_id, idempotency_key, request_fingerprint,
       status, expires_at)
     VALUES ($1, $2, $3, $4, 'fp', 'SUCCEEDED', now() + interval '1 hour')`,
    [intentId, quoteId, locations[0].id, randomUUID()],
  );
  await database.pool.query(
    `INSERT INTO tips (id, intent_id, team_location_id, currency, gross_minor, status, completed_at)
     VALUES ($1, $2, $3, 'NGN', 1000000, 'SUCCEEDED', now() - interval '1 hour')`,
    [randomUUID(), intentId, locations[0].id],
  );
  // A fee-free reward: TipMe waived its fee, not Pro's doing.
  await grantFeeFreeTips(db, {
    profileId: ADA.id,
    staffUserId: TOBI.userId,
    count: 1,
    reason: 'Test: one fee-free tip',
  });
  assert.match(
    await tip(1_000_000n, new Date(now.getTime() - 2 * HOUR)),
    /-fee-free$/,
  );

  const savings = await proSavings(db, {
    profileId: ADA.id,
    basis: 'free',
    now: new Date(),
  });
  assert.equal(savings.savedMinor, 20_000n);
  assert.equal(savings.counted, 1);
  assert.equal(savings.leftOut, 1);
});

test('a refunded or charged-back tip is not counted: the person kept nothing of it', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const now = new Date();
  const tip = makeTip(db);
  await tip(1_000_000n, new Date(now.getTime() - 6 * HOUR));
  await tip(2_000_000n, new Date(now.getTime() - 5 * HOUR));
  await db.transaction((tx) =>
    reverseTip(tx, {
      tipId: makeTip.last,
      partnerReversalId: `refund.re_${randomUUID()}`,
      refundedMinor: 2_000_000n,
    }),
  );
  const savings = await proSavings(db, {
    profileId: ADA.id,
    basis: 'free',
    now: new Date(),
  });
  assert.equal(savings.savedMinor, 20_000n);
  assert.equal(savings.counted, 1);
  assert.equal(savings.leftOut, 0);
});

test('a tip shared with a business is left out: the business took part of any saving', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const now = new Date();
  const { businessId, locations } = await seedBusiness(database);
  const { memberId } = await seedMember(database, {
    locationId: locations[0].id,
    profileId: ADA.id,
    shownName: 'Ada',
  });
  const { agreementId } = await seedAgreement(database, {
    memberId,
    businessBps: 3000,
  });
  // The share row, as the intent writes it (R2-C2), before the tip is confirmed.
  const shared = makeTip(db, {
    onTip: (tipId, quote) =>
      database.pool.query(
        `INSERT INTO tip_business_shares (tip_id, agreement_id, business_id, business_bps, share_minor)
         VALUES ($1, $2, $3, 3000, $4)`,
        [
          tipId,
          agreementId,
          businessId,
          (
            (BigInt(quote.breakdown.recipientNetMinor) * 3000n) /
            10000n
          ).toString(),
        ],
      ),
  });
  await makeTip(db)(1_000_000n, new Date(now.getTime() - 6 * HOUR));
  await shared(2_000_000n, new Date(now.getTime() - 5 * HOUR), {
    businessMemberId: memberId,
  });
  const savings = await proSavings(db, {
    profileId: ADA.id,
    basis: 'free',
    now: new Date(),
  });
  assert.equal(savings.savedMinor, 20_000n);
  assert.equal(savings.counted, 1);
  assert.equal(savings.leftOut, 1);
});
