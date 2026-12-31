import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createPaymentIntent,
  createQuote,
  deleteAccount,
  DEMO_PROFILES,
  deliverPhoneAlerts,
  forgetPhone,
  invalidateFeatureSwitches,
  mailForDomainEvent,
  mailSealing,
  markAttemptInitiated,
  myPhoneAlerts,
  notifyTipSucceeded,
  recordProviderEvent,
  savePhone,
  sweepPhoneAlerts,
} from '../../dist/index.js';
import { tellDisputeHold } from '../../dist/operations/dispute-hold.js';
import { useDatabase } from './helpers.mjs';

// Phone notifications (ADR-0020). A pretend sender stands in: nothing reaches Apple or Google.
const sealing = mailSealing(Buffer.alloc(32, 7));
const [ADA, TOBI] = DEMO_PROFILES;
const MINUTE = 60_000;
const DAY = 86_400_000;

async function setup(t, { on = true } = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const rows = async (text, values = []) =>
    (await pool.query(text, values)).rows;
  const flip = async (value) => {
    await rows(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('phone_alerts', $1, 'staff', now(), 'Set by a test')
       ON CONFLICT (key) DO UPDATE SET enabled = $1`,
      [value],
    );
    invalidateFeatureSwitches();
  };
  await flip(on);
  const session = async (userId) => {
    const id = randomUUID();
    await rows(
      `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
       VALUES ($1, $2, $3, now(), now(), now() + interval '30 days')`,
      [id, userId, randomUUID()],
    );
    return id;
  };
  const phone = async (person, over = {}) => {
    const sessionId = over.sessionId ?? (await session(person.userId));
    const token = over.token ?? `token-${randomUUID()}`;
    const { sessionId: _s, token: _t, ...choices } = over;
    await savePhone(db, {
      userId: person.userId,
      sessionId,
      platform: 'ios',
      token,
      ...choices,
    });
    return { sessionId, token };
  };
  const tip = async (profile = TOBI) => {
    const quote = await createQuote(db, {
      handle: profile === TOBI ? 'tobi' : 'ada',
      tipMinor: 200000n,
      currency: 'NGN',
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
      payerDisplayLabel: 'Ada M.',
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
      amountMinor: 200000n,
      currency: 'NGN',
      providerFeeMinor: 3000n,
      signatureVerified: true,
      payload: {},
    });
    await notifyTipSucceeded(db, {
      sealing,
      tipId: intent.tipId,
      profileId: profile.id,
    });
    return intent.tipId;
  };
  const payout = async (person, status, over = {}) => {
    const id = randomUUID();
    await rows(
      `INSERT INTO payouts (id, profile_id, amount_minor, currency, status, idempotency_key,
                            request_fingerprint, withdrawal_group_id, group_part)
       VALUES ($1, $2, $3, 'NGN', $4, $5, $5, $6, $7)`,
      [
        id,
        person.id,
        over.amount ?? 250000,
        status,
        randomUUID(),
        over.group ?? null,
        over.part ?? null,
      ],
    );
    return id;
  };
  /** Sends what is due; `answer` is what Apple or Google said. */
  const sent = [];
  const deliver = (answer = 'sent', now = new Date()) =>
    deliverPhoneAlerts(db, {
      now,
      send: async (alert) => {
        sent.push(alert);
        return typeof answer === 'function' ? answer(alert) : answer;
      },
    });
  const waiting = () =>
    rows(
      `SELECT title, body, href, status, attempts FROM phone_alerts ORDER BY created_at, id`,
    );
  return {
    ...database,
    rows,
    flip,
    session,
    phone,
    tip,
    payout,
    sent,
    deliver,
    waiting,
  };
}

test('a phone keeps its own choices: everything on, details hidden, until they are changed', async (t) => {
  const { db, phone } = await setup(t);
  const none = { userId: TOBI.userId, sessionId: randomUUID() };
  assert.deepEqual(await myPhoneAlerts(db, none), {
    available: true,
    phone: null,
  });
  const { sessionId, token } = await phone(TOBI);
  const mine = { userId: TOBI.userId, sessionId };
  assert.deepEqual((await myPhoneAlerts(db, mine)).phone, {
    tips: true,
    withdrawals: true,
    account: true,
    details: false,
  });
  await phone(TOBI, { sessionId, token, tips: false, details: true });
  // Opening the app again names the phone and nothing else: the choices stay.
  await phone(TOBI, { sessionId, token: 'token-renewed-by-the-phone' });
  assert.deepEqual((await myPhoneAlerts(db, mine)).phone, {
    tips: false,
    withdrawals: true,
    account: true,
    details: true,
  });
});

test('one phone, one person: signing in as someone else moves it and starts their choices afresh', async (t) => {
  const { db, rows, phone } = await setup(t);
  const { sessionId, token } = await phone(TOBI, { details: true });
  const next = await phone(ADA, { token });
  const list = await rows('SELECT user_id, session_id, details FROM phones');
  assert.deepEqual(list, [
    { user_id: ADA.userId, session_id: next.sessionId, details: false },
  ]);
  assert.equal(
    (await myPhoneAlerts(db, { userId: TOBI.userId, sessionId })).phone,
    null,
  );
});

test('the same person signing in again on the phone keeps their choices', async (t) => {
  const { db, rows, phone } = await setup(t);
  const { token } = await phone(TOBI, { withdrawals: false });
  const { sessionId } = await phone(TOBI, { token });
  assert.equal((await rows('SELECT id FROM phones')).length, 1);
  const mine = await myPhoneAlerts(db, { userId: TOBI.userId, sessionId });
  assert.equal(mine.phone.withdrawals, false);
});

test('turned off on this phone, only this phone is forgotten', async (t) => {
  const { db, rows, phone } = await setup(t);
  const one = await phone(TOBI);
  await phone(TOBI);
  // A session that isn't the phone's forgets nothing.
  await forgetPhone(db, { userId: ADA.userId, sessionId: one.sessionId });
  assert.equal((await rows('SELECT id FROM phones')).length, 2);
  await forgetPhone(db, { userId: TOBI.userId, sessionId: one.sessionId });
  assert.equal((await rows('SELECT id FROM phones')).length, 1);
});

test('a tip tells each of the person’s phones once, hiding who and how much unless that phone shows them', async (t) => {
  const { db, phone, tip, sent, deliver, waiting } = await setup(t);
  await phone(TOBI, { token: 'token-hidden' });
  await phone(TOBI, {
    token: 'token-shown',
    details: true,
    platform: 'android',
  });
  await phone(ADA);
  const tipId = await tip();
  await notifyTipSucceeded(db, { sealing, tipId, profileId: TOBI.id });
  assert.equal((await waiting()).length, 2);
  assert.equal(await deliver(), 2);
  const byToken = Object.fromEntries(sent.map((alert) => [alert.token, alert]));
  const { id, ...hidden } = byToken['token-hidden'];
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(hidden, {
    platform: 'ios',
    token: 'token-hidden',
    kind: 'tips',
    title: 'You got a tip',
    body: 'Open TipMe to see it.',
    href: `/dashboard/tips/${tipId}`,
  });
  assert.equal(byToken['token-shown'].platform, 'android');
  assert.equal(byToken['token-shown'].body, '₦1,900 from Ada M.');
  // Sent once, and its words aren't kept.
  assert.equal(await deliver(), 0);
  for (const row of await waiting())
    assert.deepEqual([row.status, row.title, row.body], ['sent', '', '']);
});

test('with the switch off nothing is written, and nothing waiting goes out', async (t) => {
  const { phone, tip, flip, deliver, waiting } = await setup(t, { on: false });
  await phone(TOBI);
  await tip();
  assert.equal((await waiting()).length, 0);
  await flip(true);
  await tip();
  await flip(false);
  assert.equal(await deliver(), 0);
  assert.equal((await waiting())[0].status, 'pending');
});

test('each kind can be turned off by itself', async (t) => {
  const { db, phone, tip, payout, waiting } = await setup(t);
  await phone(TOBI, { tips: false });
  await tip();
  assert.equal((await waiting()).length, 0);
  const payoutId = await payout(TOBI, 'PAID');
  await mailForDomainEvent(db, sealing, 'payout.paid', { payoutId });
  assert.equal((await waiting()).length, 1);
});

test('a withdrawal that lands or fails tells the person once, however often the event comes', async (t) => {
  const { db, phone, payout, waiting } = await setup(t);
  await phone(TOBI, { details: true });
  const paid = await payout(TOBI, 'PAID');
  const failed = await payout(TOBI, 'FAILED');
  for (let i = 0; i < 2; i += 1) {
    await mailForDomainEvent(db, sealing, 'payout.paid', { payoutId: paid });
    await mailForDomainEvent(db, sealing, 'payout.failed', {
      payoutId: failed,
    });
  }
  assert.deepEqual(
    (await waiting()).map(({ title, body, href }) => [title, body, href]),
    [
      [
        'Your withdrawal has landed',
        '₦2,500 is in your bank account.',
        '/dashboard/withdraw',
      ],
      [
        'Your withdrawal didn’t go through',
        '₦2,500 is back in your balance.',
        '/dashboard/withdraw',
      ],
    ],
  );
});

test('a withdrawal paid in parts tells the person when the last part has settled', async (t) => {
  const { db, rows, phone, payout, waiting } = await setup(t);
  await phone(TOBI, { details: true });
  const group = randomUUID();
  const first = await payout(TOBI, 'PAID', { group, part: 1, amount: 300000 });
  const last = await payout(TOBI, 'PROCESSING', {
    group,
    part: 2,
    amount: 100000,
  });
  await mailForDomainEvent(db, sealing, 'payout.paid', { payoutId: first });
  assert.equal((await waiting()).length, 0);
  await rows(`UPDATE payouts SET status = 'PAID' WHERE id = $1`, [last]);
  await mailForDomainEvent(db, sealing, 'payout.paid', { payoutId: last });
  await mailForDomainEvent(db, sealing, 'payout.paid', { payoutId: first });
  assert.deepEqual(
    (await waiting()).map((row) => row.body),
    ['₦4,000 is in your bank account.'],
  );
});

test('something wrong with the account: the bell’s words only where details are shown', async (t) => {
  const { db, phone, sent, deliver } = await setup(t);
  await phone(TOBI, { token: 'token-hidden' });
  await phone(TOBI, { token: 'token-shown', details: true });
  await db.transaction((tx) =>
    tellDisputeHold(tx, {
      disputeId: randomUUID(),
      tipId: randomUUID(),
      profileId: TOBI.id,
      heldMinor: 190000n,
      now: new Date(),
    }),
  );
  await deliver();
  const words = Object.fromEntries(
    sent.map(({ token, title, body, href }) => [token, [title, body, href]]),
  );
  assert.deepEqual(words['token-hidden'], [
    'Your account needs attention',
    'Open TipMe to see what to do.',
    '/dashboard/withdraw',
  ]);
  assert.equal(words['token-shown'][0], 'A payment is being questioned');
  assert.match(words['token-shown'][1], /₦1,900/);
});

test('signed out, a phone hears nothing more, not even what was waiting', async (t) => {
  const { rows, phone, tip, deliver, waiting, sent } = await setup(t);
  const { sessionId } = await phone(TOBI);
  await tip();
  await rows('UPDATE sessions SET revoked_at = now() WHERE id = $1', [
    sessionId,
  ]);
  await deliver();
  assert.equal(sent.length, 0);
  assert.equal((await waiting())[0].status, 'failed');
  await tip();
  assert.equal((await waiting()).length, 1);
});

test('no answer: tried again later, further apart, then given up on', async (t) => {
  const { phone, tip, deliver, waiting, sent } = await setup(t);
  await phone(TOBI);
  await tip();
  const start = Date.now() + MINUTE;
  assert.equal(await deliver('retry', new Date(start)), 0);
  assert.equal(await deliver('retry', new Date(start + 14_000)), 0);
  assert.equal(sent.length, 1);
  await deliver('retry', new Date(start + 15_000));
  assert.equal(sent.length, 2);
  assert.deepEqual(
    [(await waiting())[0].status, (await waiting())[0].attempts],
    ['pending', 2],
  );
  // The same number every time, so Apple and Google can tell a repeat from a second tip.
  assert.equal(sent[0].id, sent[1].id);
  for (const at of [2, 10, 60, 300])
    await deliver('retry', new Date(start + at * MINUTE));
  assert.equal(sent.length, 6);
  assert.equal((await waiting())[0].status, 'failed');
  assert.equal((await waiting())[0].body, '');
});

test('a sender that throws counts as no answer, and holds up nobody else', async (t) => {
  const { phone, tip, deliver, waiting } = await setup(t);
  await phone(TOBI, { token: 'token-breaks' });
  await phone(TOBI, { token: 'token-works' });
  await tip();
  const settled = await deliver((alert) => {
    if (alert.token === 'token-breaks') throw new Error('socket');
    return 'sent';
  });
  assert.equal(settled, 1);
  assert.deepEqual((await waiting()).map((row) => row.status).sort(), [
    'pending',
    'sent',
  ]);
});

test('yesterday’s news is not sent today', async (t) => {
  const { phone, tip, deliver, waiting, sent } = await setup(t);
  await phone(TOBI);
  await tip();
  await deliver('sent', new Date(Date.now() + DAY + MINUTE));
  assert.equal(sent.length, 0);
  assert.equal((await waiting())[0].status, 'failed');
});

test('the app is gone from the phone: the phone is forgotten, with what waited for it', async (t) => {
  const { rows, phone, tip, deliver, waiting } = await setup(t);
  await phone(TOBI);
  await tip();
  await tip();
  await deliver('gone');
  assert.equal((await rows('SELECT id FROM phones')).length, 0);
  assert.equal((await waiting()).length, 0);
});

test('the sweep forgets phones that are signed out and alerts a week old', async (t) => {
  const { db, rows, phone, tip, deliver, waiting } = await setup(t);
  const { sessionId } = await phone(TOBI);
  await phone(ADA);
  await tip();
  await tip(ADA);
  await deliver();
  await rows('UPDATE sessions SET expires_at = now() WHERE id = $1', [
    sessionId,
  ]);
  const at = (ms) => new Date(Date.now() + ms);
  assert.deepEqual(await sweepPhoneAlerts(db, at(MINUTE)), {
    phones: 1,
    alerts: 0,
  });
  assert.equal((await waiting()).length, 1);
  assert.deepEqual(await sweepPhoneAlerts(db, at(8 * DAY)), {
    phones: 0,
    alerts: 1,
  });
});

test('closing the account forgets its phones at once', async (t) => {
  const { db, rows, phone } = await setup(t);
  await phone(TOBI);
  await deleteAccount(db, { userId: TOBI.userId, sealing });
  assert.equal((await rows('SELECT id FROM phones')).length, 0);
});
