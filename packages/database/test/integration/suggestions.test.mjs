import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  lagosDay,
  mySuggestions,
  notNow,
  proWorth,
  recordProviderEvent,
  markAttemptInitiated,
  recordStyleTry,
  reverseTip,
} from '../../dist/index.js';
import { lastMonthOf } from '@tipme/domain';
import { useDatabase } from './helpers.mjs';

// What Home suggests, from what the page really did (approved 31 Dec 2026, board batch 42).
const [ADA, TOBI] = DEMO_PROFILES;
const DAY = 86_400_000;
const PRICE = 300_000n;

const tipper = (db) => async (tipMinor, at) => {
  const before = new Date(at.getTime() - 60_000);
  const quote = await createQuote(db, {
    handle: 'ada',
    tipMinor,
    currency: 'NGN',
    now: before,
  });
  const intent = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
    now: before,
  });
  const providerReference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference,
  });
  await recordProviderEvent(db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference,
    amountMinor: tipMinor,
    currency: 'NGN',
    providerFeeMinor: quote.breakdown.providerFeeMinor,
    signatureVerified: true,
    payload: {},
    now: at,
  });
  return intent.tipId;
};

async function start(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const { rows } = await database.pool.query(
    'SELECT id, user_id FROM profiles WHERE id = ANY($1)',
    [[ADA.id, TOBI.id]],
  );
  const userOf = (id) => rows.find((row) => row.id === id).user_id;
  const now = new Date();
  const me = { userId: userOf(ADA.id), profileId: ADA.id };
  const ask = (more = {}) =>
    mySuggestions(database.db, {
      ...me,
      priceMinor: PRICE,
      canGetPro: true,
      now,
      ...more,
    });
  return { database, tip: tipper(database.db), now, me, ask, userOf };
}
const code = async ({ database }, name, tips = [], stopped = false) => {
  const id = randomUUID();
  await database.pool.query(
    `INSERT INTO campaigns (id, profile_id, name, slug, stopped_at) VALUES ($1, $2, $3, $4, $5)`,
    [id, ADA.id, name, `c-${id.slice(0, 8)}`, stopped ? new Date() : null],
  );
  for (const tip of tips)
    await database.pool.query(
      'INSERT INTO tip_campaigns (tip_id, campaign_id) VALUES ($1, $2)',
      [tip, id],
    );
};

test('a free code first, once they are tipped on three days; and "Not now" hides it for a month', async (t) => {
  const it = await start(t);
  await it.tip(500_000n, new Date(it.now.getTime() - 5 * DAY));
  await it.tip(500_000n, new Date(it.now.getTime() - 4 * DAY));
  assert.equal((await it.ask()).home, null);
  await it.tip(500_000n, new Date(it.now.getTime() - 3 * DAY));
  // A tip 40 days ago is a tip ever, not one of the last 30 days.
  await it.tip(500_000n, new Date(it.now.getTime() - 40 * DAY));
  assert.deepEqual((await it.ask()).home, {
    kind: 'first_code',
    daysTipped: 3,
    days: 30,
  });
  await notNow(it.database.db, { ...it.me, kind: 'first_code', now: it.now });
  assert.equal((await it.ask()).home, null);
  const after = new Date(it.now.getTime() + 30 * DAY - 1);
  assert.equal((await it.ask({ now: after })).home, null);
  // Someone else's "Not now" is theirs.
  assert.equal((await it.ask()).team, true);
});

test('a code that brings tips, when the plan has no room for another', async (t) => {
  const it = await start(t);
  const tips = [];
  for (const days of [6, 5, 4, 3, 2])
    tips.push(await it.tip(500_000n, new Date(it.now.getTime() - days * DAY)));
  await code(it, 'Salon mirror', tips.slice(0, 3));
  assert.deepEqual((await it.ask()).home, {
    kind: 'more_codes',
    code: 'Salon mirror',
    tips: 3,
    of: 5,
  });
  assert.equal((await it.ask({ canGetPro: false })).home, null);
  assert.equal((await it.ask({ priceMinor: null })).home, null);
  await it.database.pool.query(
    "UPDATE profiles SET plan = 'pro' WHERE id = $1",
    [ADA.id],
  );
  assert.equal((await it.ask()).home, null);
});

test('a style tried on three days, counted once a day and forgotten after thirty', async (t) => {
  const it = await start(t);
  for (const days of [4, 3, 2])
    await it.tip(500_000n, new Date(it.now.getTime() - days * DAY));
  await code(it, 'Old one', [], true);
  const tried = (days, style = 'stage') =>
    recordStyleTry(it.database.db, {
      ...it.me,
      style,
      now: new Date(it.now.getTime() - days * DAY),
    });
  // Long ago: it starts again, not on top.
  await tried(50);
  await tried(3);
  await tried(3);
  await tried(2);
  assert.equal((await it.ask()).home, null);
  await tried(1);
  assert.deepEqual((await it.ask()).home, {
    kind: 'style',
    style: 'stage',
    times: 3,
  });
  // Thirty days on without another look, it says nothing.
  assert.equal(
    (await it.ask({ now: new Date(it.now.getTime() + 31 * DAY) })).home,
    null,
  );
  const { rows } = await it.database.pool.query(
    'SELECT mark, times FROM suggestion_marks',
  );
  assert.deepEqual(rows, [{ mark: 'style:stage', times: 3 }]);
});

test('the same style tried twice at once counts once', async (t) => {
  const it = await start(t);
  await Promise.all(
    [1, 2, 3, 4].map(() =>
      recordStyleTry(it.database.db, {
        ...it.me,
        style: 'stage',
        now: it.now,
      }),
    ),
  );
  const { rows } = await it.database.pool.query(
    'SELECT times FROM suggestion_marks',
  );
  assert.deepEqual(rows, [{ times: 1 }]);
});

test('last month: what Pro would have saved, after its price, and only then', async (t) => {
  const it = await start(t);
  const { from } = lastMonthOf(lagosDay(it.now));
  const inMonth = (day) =>
    new Date(Date.parse(`${from}T12:00:00+01:00`) + day * DAY);
  await code(it, 'Till', []);
  // ₦140,000: Pro's 2 points save ₦2,800, less than it costs.
  for (const day of [1, 2]) await it.tip(7_000_000n, inMonth(day));
  assert.equal(
    (
      await proWorth(it.database.db, {
        profileId: ADA.id,
        priceMinor: PRICE,
        now: it.now,
      })
    ).lastMonth,
    null,
  );
  // ₦182,000: ₦3,640 saved, ₦640 after ₦3,000.
  await it.tip(4_200_000n, inMonth(3));
  // The month before isn't last month.
  await it.tip(9_000_000n, inMonth(-2));
  const worth = await proWorth(it.database.db, {
    profileId: ADA.id,
    priceMinor: PRICE,
    now: it.now,
  });
  assert.deepEqual(worth.lastMonth, {
    savedMinor: '64000',
    tipsMinor: '18200000',
  });
  assert.deepEqual((await it.ask()).home, {
    kind: 'saving',
    savedMinor: '64000',
    tipsMinor: '18200000',
  });
});

test('the last 30 days’ tips are gross, and a refunded one is not counted', async (t) => {
  const it = await start(t);
  await it.tip(1_000_000n, new Date(it.now.getTime() - 2 * DAY));
  const back = await it.tip(2_000_000n, new Date(it.now.getTime() - DAY));
  await it.database.db.transaction((tx) =>
    reverseTip(tx, {
      tipId: back,
      partnerReversalId: `refund.re_${randomUUID()}`,
      refundedMinor: 2_000_000n,
    }),
  );
  const worth = await proWorth(it.database.db, {
    profileId: ADA.id,
    priceMinor: PRICE,
    now: it.now,
  });
  assert.equal(worth.tips30Minor, '1000000');
});

test('a business owner with no page is asked about their team only', async (t) => {
  const it = await start(t);
  const owner = { userId: it.userOf(TOBI.id), profileId: null };
  assert.deepEqual(await it.ask(owner), { home: null, team: true });
  await notNow(it.database.db, { ...owner, kind: 'team', now: it.now });
  assert.deepEqual(await it.ask(owner), { home: null, team: false });
  // It says nothing about Home's own.
  assert.equal((await it.ask()).team, true);
});
