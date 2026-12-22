import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createCampaign,
  createPaymentIntent,
  createQuote,
  grantOwner,
  healthMetrics,
  listCampaigns,
  openIssueFromEvent,
  recordClientEvent,
  recordProviderEvent,
  recordServerEvent,
  rollupAnalytics,
  visibilityMetrics,
  visitsToday,
} from '../../dist/index.js';
import { seedBusiness } from './business-fixtures.mjs';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

test('admin metrics', async (t) => {
  const database = await useDatabase(t);
  const q = (sql, params) =>
    database.pool.query(sql, params).then((result) => result.rows);
  const WEEK = "interval '7 days'";

  /** A tip (to Ada unless said) paid or declined through verified provider events. */
  const tip = async (outcome = 'succeeded', handle = 'ada') => {
    const quote = await createQuote(database.db, {
      handle,
      tipMinor: 200000n,
      currency: 'NGN',
    });
    const { tipId, attemptId } = await createPaymentIntent(database.db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
    });
    const [{ payer_total_minor: total }] = await q(
      'SELECT payer_total_minor FROM tip_quotes WHERE id = $1',
      [quote.quoteId],
    );
    await recordProviderEvent(database.db, {
      provider: 'mock',
      providerEventId: randomUUID(),
      eventType:
        outcome === 'succeeded' ? 'payment.succeeded' : 'payment.failed',
      attemptId,
      providerReference: `ref-${attemptId}`,
      amountMinor: BigInt(total),
      currency: 'NGN',
      providerFeeMinor: 1500n,
      signatureVerified: true,
      payload: { kind: 'test' },
    });
    return tipId;
  };
  const toLastWeek = (tipId) =>
    q(
      `UPDATE tips SET created_at = created_at - ${WEEK}, completed_at = completed_at - ${WEEK} WHERE id = $1`,
      [tipId],
    );

  await t.test(
    'health compares this week with last week, from the money tables',
    async () => {
      await database.fresh();
      for (const id of [await tip(), await tip()]) await toLastWeek(id);
      for (let i = 0; i < 3; i++) await tip();
      await q(
        'INSERT INTO fee_free_credits (profile_id, remaining) VALUES ($1, 1)',
        [ADA],
      );
      const feeFree = await tip();
      await tip('failed');
      await openIssueFromEvent(database.db, {
        eventType: 'payment.mismatch',
        dedupeKey: `payment.mismatch.${randomUUID()}`,
        payload: {},
      });

      const [{ waived }] = await q(
        `SELECT q.waived_platform_fee_minor::text AS waived FROM tips t
         JOIN payment_intents i ON i.id = t.intent_id JOIN tip_quotes q ON q.id = i.quote_id
        WHERE t.id = $1`,
        [feeFree],
      );
      assert.ok(BigInt(waived) > 0n, 'the fee-free tip waived a fee');
      const [{ gross, fees }] = await q(
        `SELECT sum(t.gross_minor)::text AS gross, sum(q.platform_fee_minor)::text AS fees
         FROM tips t JOIN payment_intents i ON i.id = t.intent_id JOIN tip_quotes q ON q.id = i.quote_id
        WHERE t.status = 'SUCCEEDED' AND t.completed_at > now() - interval '1 day'`,
      );

      const health = await healthMetrics(database.db, { now: new Date() });
      assert.deepEqual(health.money.tipCount, { thisWeek: 4, lastWeek: 2 });
      assert.equal(health.money.grossMinor.thisWeek, gross);
      assert.equal(health.money.platformFeeMinor.thisWeek, fees);
      assert.equal(health.money.rewardCostMinor.thisWeek, waived);
      assert.equal(health.money.rewardCostMinor.lastWeek, '0');
      assert.equal(health.reliability.declinedRate.thisWeek, 0.2);
      assert.equal(health.reliability.declinedRate.lastWeek, 0);
      assert.equal(health.reliability.openIssues.money, 1);
      assert.ok(health.reliability.medianConfirmSeconds.thisWeek >= 0);
      assert.deepEqual(health.recipients.recipientsTipped, {
        thisWeek: 1,
        lastWeek: 1,
      });
      assert.equal(health.recipients.recipientsReturning, 1);
    },
  );

  await t.test(
    "waived tips are left out of the week's waived figure",
    async () => {
      await database.fresh();
      await tip();
      await q(
        `INSERT INTO fee_waivers (id, scope, kind, profile_id, business_id, fee, payer, starts_at,
           ends_at, reason, set_by, approved_by, created_at)
         VALUES ($1, 'kind', 'individual', NULL, NULL, 'tip', 'tipme', now() - interval '1 day', NULL,
                 'Test rule', NULL, NULL, now() - interval '1 day')`,
        [randomUUID()],
      );
      const waivedTip = await tip();
      const [row] = await q(
        `SELECT q.waived_platform_fee_minor::text AS waived, q.fee_waiver_id FROM tips t
           JOIN payment_intents i ON i.id = t.intent_id JOIN tip_quotes q ON q.id = i.quote_id
          WHERE t.id = $1`,
        [waivedTip],
      );
      assert.ok(row.fee_waiver_id, 'the tip was waived under a rule');
      assert.ok(BigInt(row.waived) > 0n);
      const health = await healthMetrics(database.db, { now: new Date() });
      assert.equal(health.money.rewardCostMinor.thisWeek, '0');
    },
  );

  await t.test(
    'the funnel counts visits, amounts chosen, payments started and tips completed this week',
    async () => {
      await database.fresh();
      const now = new Date();
      const a = randomUUID();
      const b = randomUUID();
      const record = (event) =>
        recordClientEvent(database.db, { event, device: 'mobile', now });
      await record({
        name: 'profile_viewed',
        flowId: a,
        channel: 'qr',
        handle: 'ada',
      });
      await record({
        name: 'profile_viewed',
        flowId: a,
        channel: 'qr',
        handle: 'ada',
      });
      await record({
        name: 'profile_viewed',
        flowId: b,
        channel: 'instagram',
        handle: 'ada',
        returning: true,
      });
      await record({ name: 'amount_selected', flowId: a, handle: 'ada' });
      await record({ name: 'amount_selected', flowId: a, handle: 'ada' });
      await record({ name: 'payment_started', flowId: a, handle: 'ada' });
      await record({ name: 'qr_downloaded', flowId: randomUUID() });
      await recordServerEvent(database.db, {
        name: 'tip_completed',
        dedupeKey: `tip_completed.${randomUUID()}`,
        profileId: ADA,
      });
      const health = await healthMetrics(database.db, { now });
      assert.deepEqual(health.funnel, {
        visits: 2,
        amountSelected: 1,
        paymentStarted: 1,
        tipsCompleted: 1,
      });

      const visibility = await visibilityMetrics(database.db, {
        now,
        days: 28,
      });
      assert.equal(visibility.visits, 2);
      assert.equal(visibility.returningVisits, 1);
      assert.equal(
        visibility.byChannel.reduce((sum, c) => sum + c.visits, 0),
        visibility.visits,
        'channels add up to visits',
      );
      assert.deepEqual(
        Object.fromEntries(
          visibility.byChannel.map((c) => [c.channel, c.visits]),
        ),
        { qr: 1, instagram: 1 },
      );
      assert.deepEqual(visibility.topPages, [{ handle: 'ada', visits: 2 }]);
      assert.equal(visibility.sharing.qr_downloaded, 1);
      assert.equal(visibility.visitsPerDay.length, 28);
      assert.equal(
        visibility.visitsPerDay.reduce((sum, d) => sum + d.visits, 0),
        2,
      );
    },
  );

  await t.test(
    'celebration tips (added to a shared moment) are counted',
    async () => {
      await database.fresh();
      const tipId = await tip();
      await q(
        `UPDATE tips SET celebration_moment_id = gen_random_uuid() WHERE id = $1`,
        [tipId],
      );
      const visibility = await visibilityMetrics(database.db, {
        now: new Date(),
        days: 28,
      });
      assert.equal(visibility.celebrationTips, 1);
    },
  );

  // Tobi is the staff member below; Ada is an ordinary recipient.
  const makeStaff = () => grantOwner(database.db, { phone: '+2348000000002' });
  const lagosDate = (at) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(at);
  const totals = async (date) => {
    await rollupAnalytics(database.db, { date });
    return Object.fromEntries(
      (
        await q(
          `SELECT metric, dimension, value::int AS value FROM analytics_daily WHERE date = $1`,
          [date],
        )
      ).map((r) => [`${r.metric}|${r.dimension}`, r.value]),
    );
  };
  /** One visit, the steps to a paid tip, one share and the paid celebration tip, on one page. */
  const activity = async (handle, profileId, now) => {
    const flowId = randomUUID();
    for (const name of [
      'profile_viewed',
      'amount_selected',
      'payment_started',
      'qr_downloaded',
    ])
      await recordClientEvent(database.db, {
        event: { name, flowId, handle, channel: 'qr' },
        device: 'mobile',
        now,
      });
    await recordServerEvent(database.db, {
      name: 'tip_completed',
      dedupeKey: `tip_completed.${randomUUID()}`,
      profileId,
      at: now,
    });
    const tipId = await tip('succeeded', handle);
    await q(
      `UPDATE tips SET celebration_moment_id = gen_random_uuid() WHERE id = $1`,
      [tipId],
    );
    return tipId;
  };
  const gross = async (tipId) =>
    (
      await q('SELECT gross_minor::text AS g FROM tips WHERE id = $1', [tipId])
    )[0].g;
  const reward = async (profileId, cashMinor) => {
    const [moment] = await q(
      `INSERT INTO moments (id, profile_id, key, kind, title)
       VALUES (gen_random_uuid(), $1, gen_random_uuid()::text, 'test', 'Test') RETURNING id`,
      [profileId],
    );
    await q(
      `INSERT INTO reward_grants (id, moment_id, profile_id, kind, cash_minor)
       VALUES (gen_random_uuid(), $1, $2, 'cash', $3)`,
      [moment.id, profileId, cashMinor],
    );
  };

  /** Everything Health, Visibility and the daily totals show is Ada's alone. */
  const assertOnlyAda = async (adaTip, now) => {
    const health = await healthMetrics(database.db, { now: new Date() });
    assert.deepEqual(health.money.tipCount, { thisWeek: 1, lastWeek: 0 });
    assert.equal(health.money.grossMinor.thisWeek, await gross(adaTip));
    const [{ fee }] = await q(
      `SELECT q.platform_fee_minor::text AS fee FROM tips t
         JOIN payment_intents i ON i.id = t.intent_id JOIN tip_quotes q ON q.id = i.quote_id
        WHERE t.id = $1`,
      [adaTip],
    );
    assert.equal(health.money.platformFeeMinor.thisWeek, fee);
    assert.equal(health.money.rewardCostMinor.thisWeek, '100');
    assert.equal(health.reliability.declinedRate.thisWeek, 0);
    assert.ok(health.reliability.medianConfirmSeconds.thisWeek < 600);
    assert.deepEqual(health.recipients, {
      newSignups: { thisWeek: 1, lastWeek: 0 },
      newPages: { thisWeek: 1, lastWeek: 0 },
      livePages: 1,
      recipientsTipped: { thisWeek: 1, lastWeek: 0 },
      recipientsReturning: 0,
    });
    assert.deepEqual(health.funnel, {
      visits: 1,
      amountSelected: 1,
      paymentStarted: 1,
      tipsCompleted: 1,
    });

    const visibility = await visibilityMetrics(database.db, { now });
    assert.equal(visibility.visits, 1);
    assert.deepEqual(visibility.byChannel, [{ channel: 'qr', visits: 1 }]);
    assert.deepEqual(visibility.topPages, [{ handle: 'ada', visits: 1 }]);
    assert.equal(visibility.sharing.qr_downloaded, 1);
    assert.equal(visibility.celebrationTips, 1);

    const day = await totals(lagosDate(now));
    assert.equal(day['visits|'], 1);
    assert.equal(day['visits_by_handle|ada'], 1);
    assert.equal(day['visits_by_handle|tobi'], undefined);
    assert.equal(day['events.qr_downloaded|qr'], 1);
    assert.equal(day['events.tip_completed|'], 1);
    assert.equal(day['paid_tips_by_choice|unknown'], 1);
  };

  /** Ada and Tobi with the same activity; Tobi's also includes a slow, declined and waived tip. */
  const bothPages = async (now) => {
    await database.fresh();
    const adaTip = await activity('ada', ADA, now);
    await q(
      'INSERT INTO fee_free_credits (profile_id, remaining) VALUES ($1, 1)',
      [TOBI],
    );
    const staffTip = await activity('tobi', TOBI, now);
    await q(
      // An hour slow, but never back across the Lagos week start, whenever the test runs.
      `UPDATE tips SET created_at = greatest(
          completed_at - interval '1 hour',
          date_trunc('week', completed_at AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos')
        WHERE id = $1`,
      [staffTip],
    );
    await tip('failed', 'tobi');
    await reward(ADA, 100);
    await reward(TOBI, 700);
    return adaTip;
  };

  await t.test('staff pages are left out by default', async () => {
    const now = new Date();
    const adaTip = await bothPages(now);
    await makeStaff();
    // A staff member without a page is not a sign-up either.
    await grantOwner(database.db, { phone: '+2348000000009' });
    await assertOnlyAda(adaTip, now);
  });

  await t.test('a revoked staff member stays left out', async () => {
    const now = new Date();
    const adaTip = await bothPages(now);
    await makeStaff();
    await q('UPDATE staff SET revoked_at = now()');
    await assertOnlyAda(adaTip, now);
  });

  await t.test(
    'events under a staff page’s old username are left out',
    async () => {
      const now = new Date();
      const adaTip = await bothPages(now);
      await makeStaff();
      await q(
        `UPDATE profiles SET handle = 'tobi_new', handle_lower = 'tobi_new' WHERE id = $1`,
        [TOBI],
      );
      await q(
        `INSERT INTO handle_aliases (handle_lower, profile_id) VALUES ('tobi', $1)`,
        [TOBI],
      );
      await assertOnlyAda(adaTip, now);
    },
  );

  await t.test('includeStaff returns both', async () => {
    const now = new Date();
    await bothPages(now);
    await makeStaff();
    const health = await healthMetrics(database.db, {
      now: new Date(),
      includeStaff: true,
    });
    assert.equal(health.money.tipCount.thisWeek, 2);
    assert.ok(BigInt(health.money.rewardCostMinor.thisWeek) > 800n);
    assert.equal(health.reliability.declinedRate.thisWeek, 0.333);
    assert.equal(health.recipients.newSignups.thisWeek, 2);
    assert.equal(health.recipients.newPages.thisWeek, 2);
    assert.equal(health.recipients.livePages, 2);
    assert.equal(health.recipients.recipientsTipped.thisWeek, 2);
    assert.equal(health.funnel.visits, 2);
    assert.equal(health.funnel.tipsCompleted, 2);
    const visibility = await visibilityMetrics(database.db, {
      now,
      includeStaff: true,
    });
    assert.equal(visibility.visits, 2);
    assert.equal(visibility.sharing.qr_downloaded, 2);
    assert.equal(visibility.celebrationTips, 2);
    assert.equal(visibility.topPages.length, 2);
  });

  await t.test('safety counts keep staff', async () => {
    await database.fresh();
    await makeStaff();
    const quote = await createQuote(database.db, {
      handle: 'tobi',
      tipMinor: 200000n,
      currency: 'NGN',
    });
    const { tipId: stuck } = await createPaymentIntent(database.db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
    });
    await q(
      `UPDATE tips SET status = 'PENDING_VERIFICATION', created_at = now() - interval '1 hour' WHERE id = $1`,
      [stuck],
    );
    await openIssueFromEvent(database.db, {
      eventType: 'payment.mismatch',
      dedupeKey: `payment.mismatch.${randomUUID()}`,
      payload: { tipId: stuck },
    });
    const health = await healthMetrics(database.db, { now: new Date() });
    assert.equal(health.reliability.stuckNow, 1);
    assert.equal(health.reliability.openIssues.money, 1);
  });

  await t.test(
    'a staff creator still sees their own campaign visits',
    async () => {
      await database.fresh();
      await makeStaff();
      const now = new Date();
      const campaign = await createCampaign(database.db, TOBI, {
        name: 'Gig',
        slug: 'gig',
        now,
      });
      await recordClientEvent(database.db, {
        event: {
          name: 'profile_viewed',
          flowId: randomUUID(),
          handle: 'tobi',
          campaign: 'gig',
        },
        device: 'mobile',
        now,
      });
      const day = await totals(lagosDate(now));
      assert.equal(day[`campaign_visits|${campaign.id}`], 1);
      assert.equal(day['visits|'], undefined);
      assert.equal(day['events.profile_viewed|'], undefined);
      const list = await listCampaigns(database.db, TOBI, now);
      assert.equal(list.campaigns[0].visits, 1);
      assert.equal(await visitsToday(database.db, { profileId: TOBI, now }), 1);
    },
  );

  await t.test(
    'events with no handle, pages with no account and tips with no page still count',
    async () => {
      await database.fresh();
      await makeStaff();
      await q('UPDATE profiles SET user_id = NULL WHERE id = $1', [ADA]);
      const now = new Date();
      await recordClientEvent(database.db, {
        event: { name: 'landing_viewed', flowId: randomUUID() },
        device: 'mobile',
        now,
      });
      await tip();
      // A team tip has a location and no page (R2-D), written here as the schema allows it.
      const { locations } = await seedBusiness(database);
      const [quoteId, intentId] = [randomUUID(), randomUUID()];
      await q(
        `INSERT INTO tip_quotes (id, team_location_id, currency, tip_minor, platform_fee_minor,
           provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version, expires_at)
         VALUES ($1, $2, 'NGN', 200000, 20000, 0, 200000, 180000, 'test', now() + interval '1 hour')`,
        [quoteId, locations[0].id],
      );
      await q(
        `INSERT INTO payment_intents (id, quote_id, team_location_id, idempotency_key,
           request_fingerprint, status, expires_at)
         VALUES ($1, $2, $3, $4, 'f', 'AWAITING_PAYMENT', now() + interval '1 hour')`,
        [intentId, quoteId, locations[0].id, randomUUID()],
      );
      await q(
        `INSERT INTO tips (id, intent_id, team_location_id, currency, gross_minor, status, completed_at)
         VALUES (gen_random_uuid(), $1, $2, 'NGN', 200000, 'SUCCEEDED', now())`,
        [intentId, locations[0].id],
      );
      const health = await healthMetrics(database.db, { now: new Date() });
      assert.equal(health.recipients.livePages, 1);
      const day = await totals(lagosDate(new Date()));
      assert.equal(day['events.landing_viewed|'], 1);
      assert.equal(day['paid_tips_by_choice|unknown'], 2);
    },
  );
});
