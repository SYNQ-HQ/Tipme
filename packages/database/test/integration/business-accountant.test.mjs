import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  accountantFile,
  accountantView,
  applyUnsubscribe,
  businessReport,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  mailGate,
  mailSealing,
  markAttemptInitiated,
  openAccountantLink,
  recordProviderEvent,
  removeBusinessAccountant,
  sendAccountantCode,
  sendBusinessReportEmails,
  setBusinessAccountant,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { seedBusiness, seedManager, seedMember } from './business-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// A business's accountant (board batch 49; ADR-0028): one email, which opens the reports and nothing
// else with a code sent to it, until an owner removes it.

const [ADA, TOBI] = DEMO_PROFILES;
const lagos = (iso) => new Date(`${iso}+01:00`);
const NOW = lagos('2026-12-01T07:00:00');
const HOUR = 3_600_000;
const sealing = mailSealing(Buffer.alloc(32, 7));
const SECRET = 'test-auth-code-secret-at-least-32-chars!';
const BOOKS = 'accounts@okonbooks.example';

test('a business’s accountant', async (t) => {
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
      name: 'Mama Put',
      locations: [
        { slug: 'vi', name: 'Victoria Island' },
        { slug: 'ikoyi', name: 'Ikoyi' },
      ],
    });
    const [vi, ikoyi] = business.locations;
    const id = business.businessId;
    await q(`UPDATE businesses SET plan = 'pro' WHERE id = $1`, [id]);
    const { memberId } = await seedMember(database, {
      locationId: vi.id,
      profileId: ADA.id,
      shownName: 'Ada',
    });
    for (const at of ['2026-10-04T12:00:00', '2026-12-01T05:00:00'])
      await paid('ada', memberId, lagos(at));
    for (let day = 2; day <= 6; day += 1)
      await paid('ada', memberId, lagos(`2026-11-0${day}T12:00:00`));
    return { id, ikoyi: ikoyi.id };
  };
  const add = (s, email = BOOKS, user = ADA.userId) =>
    setBusinessAccountant(db, {
      userId: user,
      businessId: s.id,
      email,
      now: NOW,
    });
  const linkOf = async (s) =>
    (
      await q(
        `SELECT link_id FROM business_accountants WHERE business_id = $1`,
        [s.id],
      )
    )[0]?.link_id;
  const shown = async (s, user = ADA.userId) =>
    (await businessReport(db, user, s.id, { period: 'month' }, NOW)).accountant;
  const mails = async (type) =>
    (await queuedMail(db, sealing, { limit: 100 })).filter(
      (mail) => mail.type === type,
    );
  const askCode = (linkId, now = NOW) =>
    sendAccountantCode(db, sealing, { linkId, secret: SECRET, now });
  const lastCode = async () =>
    (await mails('business_accountant_code')).at(0).data.code;
  const enter = (linkId, code, now = NOW) =>
    openAccountantLink(db, { linkId, code, secret: SECRET, now });
  const view = (linkId, token, now = NOW) =>
    accountantView(db, { linkId, token, now });
  const signIn = async (linkId, now = NOW) => {
    assert.deepEqual(await askCode(linkId, now), { status: 'sent' });
    const opened = await enter(linkId, await lastCode(), now);
    assert.equal(opened.status, 'open');
    return opened.token;
  };
  const code = (wanted) => (error) => {
    assert.equal(error.code, wanted);
    return true;
  };

  await t.test('an owner adds one, changes it and removes it', async () => {
    const s = await setUp();
    assert.equal(await shown(s), null);
    assert.deepEqual(await add(s, '  Accounts@OkonBooks.example '), {
      email: BOOKS,
      stopped: false,
    });
    assert.deepEqual(await shown(s), { email: BOOKS, stopped: false });
    const first = await linkOf(s);
    // The same one again keeps their link; another gets a new one.
    await add(s);
    assert.equal(await linkOf(s), first);
    await add(s, 'books@other.example');
    assert.notEqual(await linkOf(s), first);
    assert.equal(await view(first, null), null);
    await removeBusinessAccountant(db, {
      userId: ADA.userId,
      businessId: s.id,
    });
    assert.equal(await shown(s), null);
    assert.equal((await q(`SELECT 1 FROM business_accountants`)).length, 0);
  });

  await t.test(
    'only an owner on Business Pro, and a real address',
    async () => {
      const s = await setUp();
      await seedManager(database, {
        businessId: s.id,
        locationId: s.ikoyi,
        userId: TOBI.userId,
      });
      await assert.rejects(add(s, BOOKS, TOBI.userId), code('OWNER_REQUIRED'));
      await assert.rejects(
        removeBusinessAccountant(db, { userId: TOBI.userId, businessId: s.id }),
        code('OWNER_REQUIRED'),
      );
      // A manager of one place isn't told there is one.
      await add(s);
      assert.equal(await shown(s, TOBI.userId), null);
      await assert.rejects(add(s, 'accounts@'), code('INVALID_INPUT'));
      await q(`UPDATE businesses SET plan = 'free' WHERE id = $1`, [s.id]);
      await assert.rejects(add(s), code('BUSINESS_PRO_REQUIRED'));
      // Removing always works.
      await removeBusinessAccountant(db, {
        userId: ADA.userId,
        businessId: s.id,
      });
      assert.equal(await linkOf(s), undefined);
    },
  );

  await t.test('the link asks for a code, then shows the months', async () => {
    const s = await setUp();
    await add(s);
    const link = await linkOf(s);
    assert.deepEqual(await view(link, null), {
      business: 'Mama Put',
      email: 'a•••@okonbooks.example',
      months: null,
    });
    const token = await signIn(link);
    const mail = (await mails('business_accountant_code'))[0];
    assert.equal(mail.to, BOOKS);
    assert.equal(mail.userId ?? null, null);
    // Finished months, newest first; one or two tips are never said to be which.
    assert.deepEqual((await view(link, token)).months, [
      { month: '2026-11', tips: { n: 5 } },
      { month: '2026-10', tips: { fewerThan: 3 } },
    ]);
    const file = await accountantFile(db, {
      linkId: link,
      token,
      month: '2026-11',
      now: NOW,
    });
    assert.equal(file.report.from, '2026-11');
    assert.equal(file.extras.businessName, 'Mama Put');
    // Only months on the list: never a part of this one.
    for (const month of ['2026-12', '2026-09'])
      assert.equal(
        await accountantFile(db, { linkId: link, token, month, now: NOW }),
        null,
      );
  });

  await t.test(
    'a code opens the links sent to that email, and no other, for 12 hours',
    async () => {
      const s = await setUp();
      await add(s);
      const link = await linkOf(s);
      const another = async (email) => {
        const { businessId } = await seedBusiness(database, {
          name: 'Another',
        });
        await q(`UPDATE businesses SET plan = 'pro' WHERE id = $1`, [
          businessId,
        ]);
        await add({ id: businessId }, email);
        return linkOf({ id: businessId });
      };
      // The same accountant at a second business doesn't need a second code.
      const also = await another(BOOKS);
      const theirs = await another('books@other.example');
      assert.deepEqual(await askCode(link), { status: 'sent' });
      const right = await lastCode();
      assert.deepEqual(await enter(theirs, right), { status: 'invalid' });
      const opened = await enter(link, right);
      assert.equal(opened.status, 'open');
      assert.deepEqual(
        await enter(link, right),
        { status: 'invalid' },
        'a code works once',
      );
      assert.deepEqual((await view(also, opened.token)).months, []);
      assert.equal((await view(theirs, opened.token)).months, null);
      assert.equal((await view(link, 'made-up')).months, null);
      const later = new Date(NOW.getTime() + 12 * HOUR);
      assert.equal((await view(link, opened.token, later)).months, null);
      // What is kept can't open anything, and goes once it has ended.
      const kept = () => q(`SELECT token_hash FROM business_accountant_visits`);
      const [visit] = await kept();
      assert.notEqual(visit.token_hash, opened.token);
      await signIn(link, later);
      const after = await kept();
      assert.equal(after.length, 1);
      assert.notEqual(after[0].token_hash, visit.token_hash);
    },
  );

  await t.test('five wrong codes lock it', async () => {
    const s = await setUp();
    await add(s);
    const link = await linkOf(s);
    await askCode(link);
    const wrong = (await lastCode()) === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1)
      assert.deepEqual(await enter(link, wrong), { status: 'invalid' });
    assert.equal((await enter(link, wrong)).status, 'locked');
    assert.equal((await askCode(link)).status, 'locked');
  });

  await t.test(
    'removed, replaced, off Business Pro or paused: the link stops at once',
    async () => {
      const s = await setUp();
      const stopped = async (link, token) => {
        assert.equal(await view(link, token), null);
        assert.equal(await askCode(link), null);
        assert.equal(await enter(link, '123456'), null);
        assert.equal(
          await accountantFile(db, {
            linkId: link,
            token,
            month: '2026-11',
            now: NOW,
          }),
          null,
        );
      };
      await add(s);
      const link = await linkOf(s);
      const token = await signIn(link);
      await q(`UPDATE businesses SET plan = 'free' WHERE id = $1`, [s.id]);
      await stopped(link, token);
      await q(
        `UPDATE businesses SET plan = 'pro', status = 'suspended',
           suspended_at = now(), suspended_reason = 'Test' WHERE id = $1`,
        [s.id],
      );
      await stopped(link, token);
      await q(
        `UPDATE businesses SET status = 'verified', suspended_at = NULL,
           suspended_reason = NULL WHERE id = $1`,
        [s.id],
      );
      assert.equal((await view(link, token)).months.length, 2);
      await add(s, 'books@other.example');
      await stopped(link, token);
      await removeBusinessAccountant(db, {
        userId: ADA.userId,
        businessId: s.id,
      });
      await stopped(link, token);
      for (const bad of ['', 'x', randomUUID()]) await stopped(bad, token);
    },
  );

  await t.test('the email on the 1st, until they stop it', async () => {
    const s = await setUp();
    await add(s);
    const link = await linkOf(s);
    const send = (month = '2026-11') =>
      sendBusinessReportEmails(db, { sealing, month, now: NOW });
    await send();
    await send();
    const [mail, ...more] = await mails('accountant_report_ready');
    assert.equal(more.length, 0, 'once');
    assert.equal(mail.to, BOOKS);
    assert.deepEqual(mail.data, {
      linkId: link,
      businessName: 'Mama Put',
      month: '2026-11',
    });
    const claimed = {
      ...mail,
      category: 'engagement',
      userId: null,
      expiresAt: null,
    };
    assert.equal(await mailGate(db, sealing, claimed, NOW), 'send');
    // "Stop these emails": the link says whose, as there is no account.
    assert.equal(
      await applyUnsubscribe(db, {
        userId: link,
        type: 'accountant_report_ready',
      }),
      'done',
    );
    assert.deepEqual(await shown(s), { email: BOOKS, stopped: true });
    assert.equal(
      await mailGate(db, sealing, claimed, NOW),
      'skipped_preference',
    );
    await send('2026-10');
    assert.equal((await mails('accountant_report_ready')).length, 1);
    // The reports still open, and the owner can't start the emails again.
    assert.equal((await view(link, null)).business, 'Mama Put');
    await add(s);
    assert.deepEqual(await shown(s), { email: BOOKS, stopped: true });
    // One queued before they were removed isn't sent.
    await add(s, 'books@other.example');
    assert.equal(
      await mailGate(db, sealing, claimed, NOW),
      'skipped_preference',
    );
  });
});
