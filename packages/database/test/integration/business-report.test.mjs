import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  applyUnsubscribe,
  businessReport,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  mailSealing,
  markAttemptInitiated,
  recordProviderEvent,
  sendBusinessReportEmails,
  setBusinessReportEmail,
} from '../../dist/index.js';
import {
  seedAgreement,
  seedBusiness,
  seedManager,
  seedMember,
} from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Business Pro's reports (board batch 49; ADR-0027): who may read one, which months there are, and the
// email on the 1st. What may be said of whom is in test/business-report.test.mjs.

const [ADA, TOBI] = DEMO_PROFILES;
const lagos = (iso) => new Date(`${iso}+01:00`);
const NOW = lagos('2026-12-01T07:00:00');
const sealing = mailSealing(Buffer.alloc(32, 7));

test('a business’s reports', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  const paid = async (handle, memberId, at, tipMinor = 200000n) => {
    const before = new Date(at.getTime() - 60_000);
    const quote = await createQuote(db, {
      handle,
      tipMinor,
      currency: 'NGN',
      now: before,
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      businessMemberId: memberId,
      now: before,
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
      eventType: 'payment.succeeded',
      attemptId: intent.attemptId,
      providerReference: reference,
      amountMinor: tipMinor,
      currency: 'NGN',
      providerFeeMinor: quote.breakdown.providerFeeMinor,
      signatureVerified: true,
      payload: {},
      now: at,
    });
    return { tipId: intent.tipId, net: quote.breakdown.recipientNetMinor };
  };

  const setUp = async () => {
    await database.fresh();
    const business = await seedBusiness(database, {
      locations: [
        { slug: 'vi', name: 'Victoria Island' },
        { slug: 'ikoyi', name: 'Ikoyi' },
      ],
    });
    const [vi, ikoyi] = business.locations;
    const id = business.businessId;
    await q(`UPDATE businesses SET plan = 'pro' WHERE id = $1`, [id]);
    const ada = await seedMember(database, {
      locationId: vi.id,
      profileId: ADA.id,
      shownName: 'Ada',
    });
    const tobi = await seedMember(database, {
      locationId: ikoyi.id,
      profileId: TOBI.id,
      shownName: 'Tobi',
    });
    return {
      id,
      vi: vi.id,
      ikoyi: ikoyi.id,
      ada: ada.memberId,
      tobi: tobi.memberId,
    };
  };
  const ask = (s, query = {}, user = ADA.userId, now = NOW) =>
    businessReport(db, user, s.id, { period: 'month', ...query }, now);
  const code = (wanted) => (error) => {
    assert.equal(error.code, wanted);
    return true;
  };

  await t.test(
    'no finished month with tips: when the first comes',
    async () => {
      const s = await setUp();
      assert.deepEqual(await ask(s), {
        emailMe: true,
        accountant: null,
        report: null,
        first: { on: '2027-01-01', month: '2026-12' },
      });
      // A tip this month changes nothing: the month isn't over.
      await paid('ada', s.ada, lagos('2026-12-01T03:30:00'));
      assert.equal((await ask(s)).report, null);
    },
  );

  await t.test(
    'the newest finished month, and the ones there are to go to',
    async () => {
      const s = await setUp();
      for (const at of ['2026-08-31T23:30:00', '2026-10-04T12:00:00'])
        await paid('ada', s.ada, lagos(at));
      for (let day = 2; day <= 6; day += 1)
        await paid('ada', s.ada, lagos(`2026-11-0${day}T12:00:00`));
      for (let day = 2; day <= 5; day += 1)
        await paid('tobi', s.tobi, lagos(`2026-11-0${day}T13:00:00`));
      const { report, emailMe } = await ask(s);
      assert.equal(emailMe, true);
      assert.equal(report.from, '2026-11');
      assert.deepEqual(report.tips, { n: 9 });
      assert.deepEqual(report.tipsBefore, { fewerThan: 3 });
      // Two people were tipped: no naira.
      assert.deepEqual(report.amount, { hidden: true });
      assert.deepEqual(
        report.places.map((place) => [place.name, place.tips]),
        [
          ['Victoria Island', { n: 5 }],
          ['Ikoyi', { n: 4 }],
        ],
      );
      assert.equal(report.shared, false);
      assert.deepEqual([report.older, report.newer], ['2026-10', null]);

      const august = (await ask(s, { month: '2026-08' })).report;
      assert.deepEqual(august.tips, { fewerThan: 3 });
      assert.deepEqual([august.older, august.newer], [null, '2026-09']);
      // Before there was anything, or after the last finished month: the nearest there is.
      assert.equal((await ask(s, { month: '2020-01' })).report.from, '2026-08');
      assert.equal((await ask(s, { month: '2027-05' })).report.from, '2026-11');

      const quarter = (await ask(s, { period: 'quarter' })).report;
      assert.deepEqual([quarter.from, quarter.to], ['2026-09', '2026-11']);
      assert.deepEqual(quarter.tips, { n: 10 });
      assert.deepEqual([quarter.older, quarter.newer], ['2026-08', null]);
      const year = (await ask(s, { period: 'year' })).report;
      assert.deepEqual(
        [year.from, year.to, year.soFar],
        ['2026-01', '2026-11', true],
      );
      assert.deepEqual([year.older, year.newer], [null, null]);
      // From the next year, last year is whole.
      const later = (
        await ask(
          s,
          { period: 'year', month: '2026-03' },
          ADA.userId,
          lagos('2027-03-02T09:00:00'),
        )
      ).report;
      assert.deepEqual([later.to, later.soFar], ['2026-12', false]);
      assert.deepEqual([later.older, later.newer], [null, '2027-02']);
    },
  );

  await t.test(
    'an owner sees every place, a manager of one place only theirs, and nobody else anything',
    async () => {
      const s = await setUp();
      for (let day = 2; day <= 6; day += 1) {
        await paid('ada', s.ada, lagos(`2026-11-0${day}T12:00:00`));
        await paid('tobi', s.tobi, lagos(`2026-11-0${day}T13:00:00`));
      }
      await assert.rejects(ask(s, {}, TOBI.userId), code('NOT_A_MANAGER'));
      await seedManager(database, {
        businessId: s.id,
        userId: TOBI.userId,
        role: 'location_manager',
        locationId: s.ikoyi,
      });
      const { report, emailMe } = await ask(s, {}, TOBI.userId);
      assert.equal(emailMe, null);
      assert.deepEqual(report.tips, { n: 5 });
      assert.deepEqual(
        report.places.map((place) => place.name),
        ['Ikoyi'],
      );
      assert.doesNotMatch(JSON.stringify(report), /Victoria|Ada/);
      await assert.rejects(
        setBusinessReportEmail(db, TOBI.userId, s.id, false),
        code('OWNER_REQUIRED'),
      );
    },
  );

  await t.test('only on Business Pro', async () => {
    const s = await setUp();
    await q(`UPDATE businesses SET plan = 'free' WHERE id = $1`, [s.id]);
    await assert.rejects(ask(s), code('BUSINESS_PRO_REQUIRED'));
  });

  await t.test(
    'tips shared with the business are said, so nobody calls them what staff kept',
    async () => {
      const s = await setUp();
      for (let day = 2; day <= 6; day += 1)
        await paid('ada', s.ada, lagos(`2026-11-0${day}T12:00:00`));
      assert.equal((await ask(s)).report.shared, false);
      const { agreementId } = await seedAgreement(database, {
        memberId: s.ada,
        businessBps: 1000,
      });
      await q(
        `INSERT INTO tip_business_shares (tip_id, agreement_id, business_id, business_bps, share_minor)
         SELECT t.id, $1, $2, 1000, q.recipient_net_minor / 10
           FROM tips t JOIN payment_intents i ON i.id = t.intent_id
           JOIN tip_quotes q ON q.id = i.quote_id LIMIT 1`,
        [agreementId, s.id],
      );
      assert.equal((await ask(s)).report.shared, true);
    },
  );

  await t.test(
    'the email: each owner once, counts only, and not who turned it off',
    async () => {
      const s = await setUp();
      const send = (month = '2026-11') =>
        sendBusinessReportEmails(db, { sealing, month, now: NOW });
      const queued = () =>
        q(
          `SELECT type, user_id, dedupe_key FROM mail_messages WHERE type = 'business_report_ready'`,
        );
      await q(
        `UPDATE users SET email = 'ada@example.test', email_verified_at = now() WHERE id = $1`,
        [ADA.userId],
      );
      // No tips in the month: no email.
      assert.deepEqual(await send(), { queued: 0 });
      for (let day = 2; day <= 6; day += 1)
        await paid('ada', s.ada, lagos(`2026-11-0${day}T12:00:00`));
      await q(`UPDATE businesses SET plan = 'free' WHERE id = $1`, [s.id]);
      assert.deepEqual(await send(), { queued: 0 }, 'not on Business Pro');
      await q(`UPDATE businesses SET plan = 'pro' WHERE id = $1`, [s.id]);

      await setBusinessReportEmail(db, ADA.userId, s.id, false);
      assert.equal((await ask(s)).emailMe, false);
      assert.deepEqual(await send(), { queued: 0 }, 'turned off');
      await setBusinessReportEmail(db, ADA.userId, s.id, true);
      assert.deepEqual(await send(), { queued: 1 });
      assert.deepEqual(await send(), { queued: 0 }, 'once');
      assert.deepEqual(await queued(), [
        {
          type: 'business_report_ready',
          user_id: ADA.userId,
          dedupe_key: `business_report.${s.id}.2026-11.${ADA.userId}`,
        },
      ]);
      // The link in the email turns off the same thing.
      assert.equal(
        await applyUnsubscribe(db, {
          userId: ADA.userId,
          type: 'business_report_ready',
        }),
        'done',
      );
      assert.equal((await ask(s)).emailMe, false);
    },
  );
});
