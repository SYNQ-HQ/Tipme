import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createCampaign,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  earningsFigures,
  earningsTrend,
  markAttemptInitiated,
  recordProviderEvent,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

// The figures under the poster Earnings chart: what supporters gave, the fees, where tips came from,
// the average before the fee and what Pro kept, all from the quotes' own recorded amounts, over the
// same confirmed tips the chart counts. Money stays in kobo.
const [ADA] = DEMO_PROFILES;
const lagos = (iso) => new Date(`${iso}+01:00`);

function makeTip(db, pool) {
  return async (tipMinor, at, { pendingOnly = false } = {}) => {
    const quote = await createQuote(db, {
      handle: 'ada',
      tipMinor,
      currency: 'NGN',
      now: new Date(at.getTime() - 60_000),
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      now: new Date(at.getTime() - 60_000),
    });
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
    const row = await pool.query('SELECT id FROM tips WHERE intent_id = $1', [
      intent.intentId,
    ]);
    return {
      tipId: row.rows[0].id,
      gross: BigInt(tipMinor),
      fees:
        BigInt(quote.breakdown.platformFeeMinor) +
        BigInt(quote.breakdown.providerFeeMinor),
      net: BigInt(quote.breakdown.recipientNetMinor),
    };
  };
}

test('figures: gross, fees, average, sources and Pro kept over the 12 weeks, 12 months and the years', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  await pool.query("UPDATE profiles SET plan = 'pro' WHERE id = $1", [ADA.id]);
  const tip = makeTip(db, pool);
  const now = lagos('2026-12-13T12:00:00');

  const campaign = await createCampaign(db, ADA.id, {
    name: 'Instagram bio',
    slug: 'instagram',
    now: lagos('2026-09-01T09:00:00'),
  });
  const attribute = (tipId) =>
    pool.query(
      'INSERT INTO tip_campaigns (tip_id, campaign_id) VALUES ($1, $2)',
      [tipId, campaign.id],
    );

  // Inside the 12 weeks (from Mon 21 Sep 2026): two from the campaign, one celebration, two plain.
  const a = await tip(350000n, lagos('2026-12-08T10:00:00'));
  await attribute(a.tipId);
  const b = await tip(200000n, lagos('2026-11-20T10:00:00'));
  await attribute(b.tipId);
  const c = await tip(500000n, lagos('2026-10-10T10:00:00'));
  await pool.query('UPDATE tips SET celebration_moment_id = $2 WHERE id = $1', [
    c.tipId,
    randomUUID(),
  ]);
  const d = await tip(250000n, lagos('2026-12-01T10:00:00'));
  const e = await tip(400000n, lagos('2026-09-25T10:00:00'));
  // Before the 12 weeks, inside the 12 months and the years: not in the weeks' figures.
  const f = await tip(600000n, lagos('2026-03-05T10:00:00'));
  // An earlier year.
  const g = await tip(200000n, lagos('2024-06-01T10:00:00'));
  // Being confirmed: never counted.
  await tip(900000n, lagos('2026-12-05T10:00:00'), { pendingOnly: true });

  const inWeeks = [a, b, c, d, e];
  const sum = (tips, key) => tips.reduce((s, x) => s + x[key], 0n);
  const weeks = await earningsFigures(db, ADA.id, {
    unit: 'week',
    basis: 'pro',
    now,
  });
  assert.equal(weeks.from, '2026-09-21');
  assert.equal(weeks.to, '2026-12-13');
  assert.equal(weeks.tips, 5);
  assert.equal(weeks.grossMinor, sum(inWeeks, 'gross').toString());
  assert.equal(weeks.feesMinor, sum(inWeeks, 'fees').toString());
  assert.equal(weeks.netMinor, sum(inWeeks, 'net').toString());
  assert.equal(
    BigInt(weeks.grossMinor) - BigInt(weeks.feesMinor),
    BigInt(weeks.netMinor),
  );
  // Average before the fee, rounded half up to the kobo.
  const gross = sum(inWeeks, 'gross');
  assert.equal(weeks.averageGrossMinor, ((gross * 2n + 5n) / 10n).toString());
  // Sources: the campaign by name, the celebration, the page; biggest net first; shares of the net.
  assert.deepEqual(
    weeks.sources.map((s) => [s.kind, s.name, s.tips]),
    [
      ['page', null, 2],
      ['campaign', 'Instagram bio', 2],
      ['celebration', null, 1],
    ],
  );
  assert.equal(
    weeks.sources.find((s) => s.kind === 'campaign').netMinor,
    (a.net + b.net).toString(),
  );
  assert.equal(
    weeks.sources.reduce((s, x) => s + BigInt(x.netMinor), 0n),
    BigInt(weeks.netMinor),
  );
  // Pro kept: Free's 5% of each gross less the fee taken (Pro 3%), from the quotes' own amounts.
  assert.equal(weeks.proKept.basis, 'pro');
  assert.equal(weeks.proKept.counted, 5);
  assert.equal(weeks.proKept.leftOut, 0);
  assert.equal(weeks.proKept.freeBps, 500);
  assert.equal(weeks.proKept.proBps, 300);
  assert.equal(
    weeks.proKept.amountMinor,
    inWeeks
      .reduce((s, x) => s + ((x.gross * 500n + 5000n) / 10000n - x.fees), 0n)
      .toString(),
  );

  const months = await earningsFigures(db, ADA.id, {
    unit: 'month',
    basis: 'pro',
    now,
  });
  assert.equal(months.from, '2026-01-01');
  assert.equal(months.tips, 6);
  assert.equal(months.grossMinor, sum([...inWeeks, f], 'gross').toString());

  const years = await earningsFigures(db, ADA.id, {
    unit: 'year',
    basis: 'pro',
    now,
  });
  assert.equal(years.from, '2024-01-01');
  assert.equal(years.tips, 7);
  assert.equal(years.grossMinor, sum([...inWeeks, f, g], 'gross').toString());

  // The years selector covers the years that have tips, oldest first, 2025 empty between.
  const trend = await earningsTrend(db, ADA.id, { unit: 'year', now });
  assert.deepEqual(
    trend.points.map((p) => [p.from, p.tips, p.complete]),
    [
      ['2024-01-01', 1, true],
      ['2025-01-01', 0, true],
      ['2026-01-01', 6, false],
    ],
  );
  assert.equal(trend.unit, 'year');
});

test('figures: no tips gives zeros, no average, no sources and no Pro figure', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db } = database;
  const now = lagos('2026-12-13T12:00:00');
  const empty = await earningsFigures(db, ADA.id, {
    unit: 'month',
    basis: 'pro',
    now,
  });
  assert.equal(empty.tips, 0);
  assert.equal(empty.grossMinor, '0');
  assert.equal(empty.feesMinor, '0');
  assert.equal(empty.averageGrossMinor, null);
  assert.deepEqual(empty.sources, []);
  assert.equal(empty.proKept, null);
  const trend = await earningsTrend(db, ADA.id, { unit: 'year', now });
  assert.deepEqual(
    trend.points.map((p) => [p.from, p.tips, p.complete]),
    [['2026-01-01', 0, false]],
  );
});

test('figures: a Free page reads all time, its best month, and what Pro would have kept', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  await pool.query("UPDATE profiles SET plan = 'free' WHERE id = $1", [ADA.id]);
  const tip = makeTip(db, pool);
  const now = lagos('2026-12-13T12:00:00');
  const a = await tip(300000n, lagos('2026-12-08T10:00:00'));
  const b = await tip(200000n, lagos('2026-12-09T10:00:00'));
  const c = await tip(400000n, lagos('2025-03-05T10:00:00'));
  await tip(900000n, lagos('2026-12-05T10:00:00'), { pendingOnly: true });
  const all = await earningsFigures(db, ADA.id, {
    unit: 'all',
    basis: 'free',
    now,
  });
  assert.equal(all.unit, 'all');
  assert.equal(all.tips, 3);
  assert.equal(all.grossMinor, (a.gross + b.gross + c.gross).toString());
  assert.equal(all.feesMinor, (a.fees + b.fees + c.fees).toString());
  // The best month by what was kept: December 2026 (a + b) beats March 2025 (c).
  assert.deepEqual(all.best, {
    from: '2026-12-01',
    netMinor: (a.net + b.net).toString(),
    tips: 2,
  });
  // Free: the fee taken less what today's Pro rate (3%) would take, from the quotes' own amounts.
  const pro = (x) => (x * 300n + 5000n) / 10000n;
  assert.equal(all.proKept.basis, 'free');
  assert.equal(all.proKept.counted, 3);
  assert.equal(
    all.proKept.amountMinor,
    [a, b, c].reduce((s, x) => s + (x.fees - pro(x.gross)), 0n).toString(),
  );
  assert.equal(all.proKept.freeBps, 500);
  assert.equal(all.proKept.proBps, 300);
  // The span and best only for all time; a week keeps no best (the chart has its own).
  const week = await earningsFigures(db, ADA.id, {
    unit: 'week',
    basis: 'free',
    now,
  });
  assert.equal(week.best, null);
});
