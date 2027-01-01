import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  createPaymentIntent,
  createQuote,
  deleteAccount,
  mailSealing,
  markAttemptInitiated,
  recordProviderEvent,
  requestWithdrawal,
  requestWithdrawalPinCode,
  setWithdrawalPin,
  withdrawalPinState,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { AT_12_NOV_PLAN_FEES, TOBI, useDatabase } from './helpers.mjs';

// The withdrawal PIN (owner, 24 Dec 2026; ADR-0017).

const { createMockProvider } = await import('../../../payments/dist/index.js');
const { Redis } = createRequire(
  new URL('../../../payments/package.json', import.meta.url),
)('ioredis');
const sealing = mailSealing(Buffer.alloc(32, 7));
const SECRET = 'test-auth-code-secret-at-least-32-chars!';
const TOBI_USER = '00000000-0000-7000-8000-000000007b11';
const EMAIL = 'tobi-pin@example.test';
const PIN = '4826';
const HOUR = 3_600_000;

test('the withdrawal PIN', async (t) => {
  const database = await useDatabase(t, AT_12_NOV_PLAN_FEES);
  const { db, pool } = database;
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  t.after(() => redis.quit());
  const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
  let provider;

  const switchTo = (on) =>
    q(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('withdrawal_pin', $1, 'default', now(), 'Test')
         ON CONFLICT (key) DO UPDATE SET enabled = $1`,
      [on],
    );
  /** Tobi, with an email and a paid ₦20,000 tip to withdraw from; the switch on. */
  const fresh = async ({ on = true } = {}) => {
    await database.fresh();
    provider = createMockProvider({
      redis,
      prefix: `pin-${randomUUID().slice(0, 8)}`,
    });
    await q(
      `UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2`,
      [EMAIL, TOBI_USER],
    );
    const quote = await createQuote(db, {
      handle: 'tobi',
      tipMinor: 2000000n,
      currency: 'NGN',
    });
    const intent = await createPaymentIntent(db, {
      quoteId: quote.quoteId,
      idempotencyKey: randomUUID(),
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
      amountMinor: 2000000n,
      currency: 'NGN',
      providerFeeMinor: 3000n,
      signatureVerified: true,
      payload: {},
    });
    await switchTo(on);
  };
  const mails = async (type) =>
    (await queuedMail(db, sealing, { limit: 100 })).filter(
      (mail) => mail.type === type,
    );
  const askCode = (now) =>
    requestWithdrawalPinCode(db, sealing, {
      userId: TOBI_USER,
      secret: SECRET,
      ...(now ? { now } : {}),
    });
  const newestCode = async () =>
    (await mails('withdrawal_pin_code'))[0].data.code;
  const save = (code, pin = PIN, now) =>
    setWithdrawalPin(db, sealing, {
      userId: TOBI_USER,
      code,
      pin,
      secret: SECRET,
      ...(now ? { now } : {}),
    });
  const setPin = async (pin = PIN, now) => {
    assert.deepEqual(await askCode(now), { status: 'sent' });
    return save(await newestCode(), pin, now);
  };
  const withdraw = (pin, options = {}) =>
    requestWithdrawal(db, {
      profileId: TOBI,
      amountMinor: options.amountMinor ?? 200000n,
      idempotencyKey: options.key ?? randomUUID(),
      providers: { active: options.provider ?? provider, withdrawOnly: [] },
      ...(options.now ? { now: options.now } : {}),
      ...(options.bare
        ? {}
        : { pin: { entered: pin, secret: SECRET, sealing } }),
    });
  /** The refusal's code and detail, or 'ok'. */
  const said = (promise) =>
    promise.then(
      () => 'ok',
      (error) => (error.detail ? `${error.code}:${error.detail}` : error.code),
    );
  const state = (now) =>
    withdrawalPinState(db, { userId: TOBI_USER, ...(now ? { now } : {}) });
  const row = async () => (await q('SELECT * FROM withdrawal_pins'))[0];
  const payoutCount = () => database.count('payouts');

  await t.test(
    'switch off: withdrawals are as today, PIN or no PIN',
    async () => {
      await fresh();
      await setPin();
      await switchTo(false);
      assert.equal((await state()).required, false);
      assert.equal(await said(withdraw(undefined, { bare: true })), 'ok');
      assert.equal(await said(withdraw(undefined)), 'ok');
      assert.equal(
        await said(withdraw('0001')),
        'ok',
        'a wrong one is ignored',
      );
      assert.equal((await row()).failures, 0);
      // Nothing can be asked for or set while it is off, and no code is spent.
      assert.deepEqual(await askCode(), { status: 'off' });
      assert.deepEqual(await save('123456'), { status: 'off' });
    },
  );

  await t.test(
    'a first PIN: emailed code, set, then used at once',
    async () => {
      await fresh();
      assert.deepEqual(await state(), {
        required: true,
        set: false,
        locked: false,
        triesLeft: 5,
        withdrawalsFrom: null,
        resetFrom: null,
      });
      assert.equal(await said(withdraw('4826')), 'WITHDRAWAL_PIN_NOT_SET');
      assert.equal(
        await said(withdraw(undefined, { bare: true })),
        'WITHDRAWAL_PIN_NOT_SET',
      );
      assert.deepEqual(await setPin(), { status: 'set' });
      const [notice] = await mails('withdrawal_pin_changed');
      assert.deepEqual(notice.data, { how: 'set' });
      assert.equal((await state()).set, true);
      assert.equal(await said(withdraw(undefined)), 'WITHDRAWAL_PIN_REQUIRED');
      assert.equal(
        await said(withdraw(undefined, { bare: true })),
        'WITHDRAWAL_PIN_REQUIRED',
      );
      assert.equal(await payoutCount(), 0);
      assert.equal(await said(withdraw(PIN)), 'ok');
      assert.equal(await payoutCount(), 1);
    },
  );

  await t.test('only a salted, keyed, slow hash is kept', async () => {
    await fresh();
    await setPin();
    const first = await row();
    assert.match(first.pin_hash, /^scrypt\$15\$8\$1\$[\w-]{22}\$[\w-]{43}$/);
    assert.ok(!JSON.stringify(first).includes(`"${PIN}"`));
    await setPin();
    assert.notEqual((await row()).pin_hash, first.pin_hash, 'a new salt');
    // Another secret can't check it: the hash alone, without the server's key, is not enough.
    assert.equal(
      await said(
        requestWithdrawal(db, {
          profileId: TOBI,
          amountMinor: 200000n,
          idempotencyKey: randomUUID(),
          providers: { active: provider, withdrawOnly: [] },
          now: new Date(Date.now() + 25 * HOUR),
          pin: { entered: PIN, secret: `${SECRET}x`, sealing },
        }),
      ),
      'WITHDRAWAL_PIN_WRONG:4',
    );
    // No mail about the PIN carries it.
    for (const mail of await queuedMail(db, sealing, { limit: 100 }))
      if (mail.type !== 'withdrawal_pin_code')
        assert.ok(!JSON.stringify(mail.data).includes(PIN), mail.type);
  });

  await t.test('an easy PIN is refused before the code is spent', async () => {
    await fresh();
    await askCode();
    const code = await newestCode();
    for (const pin of ['1111', '2345', '7890', '4321'])
      assert.equal(await said(save(code, pin)), 'WITHDRAWAL_PIN_TOO_EASY');
    assert.equal(await said(save(code, '12a4')), 'INVALID_INPUT');
    assert.deepEqual(await save(code), { status: 'set' });
  });

  await t.test(
    'five wrong tries lock; the count survives the refusals; a right one in between clears it',
    async () => {
      await fresh();
      await setPin();
      for (const left of [4, 3, 2, 1]) {
        assert.equal(
          await said(withdraw('9043')),
          `WITHDRAWAL_PIN_WRONG:${left}`,
        );
        assert.equal((await state()).triesLeft, left);
      }
      assert.equal(await said(withdraw(PIN)), 'ok');
      assert.equal((await state()).triesLeft, 5);
      for (const left of [4, 3, 2, 1])
        assert.equal(
          await said(withdraw('9043')),
          `WITHDRAWAL_PIN_WRONG:${left}`,
        );
      assert.equal(await said(withdraw('9043')), 'WITHDRAWAL_PIN_LOCKED');
      assert.equal(await said(withdraw(PIN)), 'WITHDRAWAL_PIN_LOCKED');
      const locked = await state();
      assert.equal(locked.locked, true);
      assert.equal(locked.triesLeft, 0);
      assert.equal(await payoutCount(), 1);
      assert.equal((await mails('withdrawal_pin_locked')).length, 1);
      // It does not wear off: only a new PIN opens withdrawals.
      const later = new Date(Date.now() + 30 * 24 * HOUR);
      assert.equal(
        await said(withdraw(PIN, { now: later })),
        'WITHDRAWAL_PIN_LOCKED',
      );
    },
  );

  await t.test(
    'guesses at the same moment: five are judged, however many arrive, and the right one among the rest is no use',
    async () => {
      await fresh();
      await setPin();
      const wrong = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          said(withdraw(String(5000 + i * 7))),
        ),
      );
      const judged = wrong.filter((w) => w.startsWith('WITHDRAWAL_PIN_WRONG'));
      assert.deepEqual(judged.sort(), [
        'WITHDRAWAL_PIN_WRONG:1',
        'WITHDRAWAL_PIN_WRONG:2',
        'WITHDRAWAL_PIN_WRONG:3',
        'WITHDRAWAL_PIN_WRONG:4',
      ]);
      assert.equal(
        wrong.filter((w) => w === 'WITHDRAWAL_PIN_LOCKED').length,
        16,
      );
      assert.equal((await row()).failures, 5);
      assert.equal((await mails('withdrawal_pin_locked')).length, 1);
      assert.equal(await said(withdraw(PIN)), 'WITHDRAWAL_PIN_LOCKED');
      assert.equal(await payoutCount(), 0);
    },
  );

  await t.test(
    'a reset opens a locked PIN, then withdrawals wait 24 hours; a first PIN never waits',
    async () => {
      await fresh();
      await setPin();
      for (let i = 0; i < 5; i += 1) await said(withdraw('9043'));
      const at = new Date();
      const done = await setPin('7391', at);
      const from = new Date(at.getTime() + 24 * HOUR);
      assert.deepEqual(done, { status: 'reset', withdrawalsFrom: from });
      const waiting = await state(at);
      assert.equal(waiting.locked, false);
      assert.equal(waiting.triesLeft, 5);
      assert.equal(waiting.withdrawalsFrom, from.toISOString());
      const wait = `WITHDRAWAL_PIN_WAIT:${from.toISOString()}`;
      // Right or wrong, nothing is judged while it waits.
      assert.equal(await said(withdraw('7391')), wait);
      assert.equal(await said(withdraw(PIN)), wait);
      assert.equal((await row()).failures, 0);
      const almost = new Date(from.getTime() - 1);
      assert.equal(await said(withdraw('7391', { now: almost })), wait);
      assert.equal(await said(withdraw('7391', { now: from })), 'ok');
      assert.equal((await state(from)).withdrawalsFrom, null);
      assert.equal(
        await said(withdraw(PIN, { now: from })),
        'WITHDRAWAL_PIN_WRONG:4',
        'the old PIN is gone',
      );
      const [notice] = await mails('withdrawal_pin_changed');
      assert.deepEqual(notice.data, {
        how: 'reset',
        withdrawalsFrom: from.toISOString(),
      });
    },
  );

  await t.test(
    'a retry of an accepted withdrawal gets its payout, never judged: no PIN, a wrong PIN, locked or waiting',
    async () => {
      await fresh();
      await setPin();
      const key = randomUUID();
      const first = await withdraw(PIN, { key });
      const same = async (pin, options) => {
        const again = await withdraw(pin, { key, ...options });
        assert.equal(again.payoutId, first.payoutId);
        assert.equal(again.replayed, true);
      };
      await same(PIN);
      await same('9043');
      await same(undefined, { bare: true });
      assert.equal((await row()).failures, 0);
      for (let i = 0; i < 5; i += 1) await said(withdraw('9043'));
      await same(PIN);
      await setPin('7391');
      await same(PIN);
      assert.equal(await payoutCount(), 1);
    },
  );

  await t.test('a double submit pays once and counts nothing', async () => {
    await fresh();
    await setPin();
    const key = randomUUID();
    const both = await Promise.all([
      withdraw(PIN, { key }),
      withdraw(PIN, { key }),
    ]);
    assert.equal(both[0].payoutId, both[1].payoutId);
    assert.equal(await payoutCount(), 1);
    assert.equal((await row()).failures, 0);
  });

  /** A provider whose balance read waits, so something can happen after the PIN was checked. */
  const during = (act) => {
    let ran = false;
    return new Proxy(provider, {
      get(target, name) {
        const value = target[name];
        if (typeof value !== 'function') return value;
        return async (...args) => {
          if (!ran) {
            ran = true;
            await act();
          }
          return value.apply(target, args);
        };
      },
    });
  };

  await t.test(
    'what changes after the PIN was checked still stops it',
    async () => {
      await fresh();
      await setPin();
      // Replaced meanwhile: the old PIN, though right when checked, moves nothing.
      assert.match(
        await said(withdraw(PIN, { provider: during(() => setPin('7391')) })),
        /^WITHDRAWAL_PIN_WAIT:/,
      );
      await fresh();
      await setPin();
      assert.equal(
        await said(
          withdraw(PIN, {
            provider: during(async () => {
              for (let i = 0; i < 5; i += 1) await said(withdraw('9043'));
            }),
          }),
        ),
        'WITHDRAWAL_PIN_LOCKED',
      );
      // Turned on meanwhile: a request that was asked for no PIN is asked now.
      await fresh();
      await setPin();
      await switchTo(false);
      assert.equal(
        await said(
          withdraw(undefined, { provider: during(() => switchTo(true)) }),
        ),
        'WITHDRAWAL_PIN_REQUIRED',
      );
      // Turned off meanwhile: as today.
      assert.equal(
        await said(withdraw(PIN, { provider: during(() => switchTo(false)) })),
        'ok',
      );
      assert.equal(await payoutCount(), 1);
    },
  );

  await t.test(
    'a switch that can’t be read refuses the withdrawal, PIN or no PIN',
    async () => {
      await fresh();
      await setPin();
      await q('ALTER TABLE feature_switches RENAME TO feature_switches_away');
      try {
        for (const attempt of [
          () => withdraw(PIN),
          () => withdraw(undefined, { bare: true }),
        ])
          await assert.rejects(attempt, { name: 'PersistenceError' });
        await assert.rejects(state(), { name: 'PersistenceError' });
      } finally {
        await q('ALTER TABLE feature_switches_away RENAME TO feature_switches');
      }
      // Lost only by the time the payout would be written.
      try {
        await assert.rejects(
          withdraw(PIN, {
            provider: during(() =>
              q('ALTER TABLE feature_switches RENAME TO feature_switches_away'),
            ),
          }),
          { name: 'PersistenceError' },
        );
      } finally {
        await q('ALTER TABLE feature_switches_away RENAME TO feature_switches');
      }
      assert.equal(await payoutCount(), 0);
      assert.equal((await row()).failures, 0);
    },
  );

  await t.test(
    'a lost switch row still asks a person with a PIN for it; one without a PIN is as before',
    async () => {
      await fresh();
      await setPin();
      await q('DELETE FROM feature_switches');
      assert.equal(await said(withdraw(undefined)), 'WITHDRAWAL_PIN_REQUIRED');
      assert.equal(await said(withdraw('9043')), 'WITHDRAWAL_PIN_WRONG:4');
      assert.equal((await state()).required, true);
      assert.equal(await said(withdraw(PIN)), 'ok');
      assert.equal((await setPin('7391')).status, 'reset');
      // Lost only by the time the payout would be written.
      await fresh();
      await setPin();
      await switchTo(false);
      assert.equal(
        await said(
          withdraw(undefined, {
            provider: during(() => q('DELETE FROM feature_switches')),
          }),
        ),
        'WITHDRAWAL_PIN_REQUIRED',
      );
      await q('DELETE FROM withdrawal_pins');
      assert.equal((await state()).required, false);
      assert.equal(await said(withdraw(undefined)), 'ok');
      assert.deepEqual(await askCode(), { status: 'off' });
    },
  );

  await t.test('the code: its own purpose, once, its own lockout', async () => {
    await fresh();
    await askCode();
    const code = await newestCode();
    const wrong = code === '111111' ? '222222' : '111111';
    // A code made for another purpose does nothing here.
    await q(`UPDATE email_codes SET purpose = 'payout_destination'`);
    assert.deepEqual(await save(code), { status: 'invalid' });
    await q(`UPDATE email_codes SET purpose = 'withdrawal_pin'`);
    assert.deepEqual(await save(code), { status: 'set' });
    assert.deepEqual(await save(code, '7391'), { status: 'invalid' }, 'spent');
    await askCode();
    for (let i = 0; i < 4; i += 1)
      assert.deepEqual(await save(wrong), { status: 'invalid' });
    assert.equal((await save(wrong)).status, 'locked');
    assert.equal((await save(await newestCode(), '7391')).status, 'locked');
    assert.equal((await askCode()).status, 'locked');
    const [lock] = await q('SELECT purpose FROM email_code_purpose_lockouts');
    assert.equal(lock.purpose, 'withdrawal_pin');
    // Wrong codes never touch the PIN that is set.
    assert.equal(await said(withdraw(PIN)), 'ok');
  });

  await t.test('one code used twice at once sets one PIN', async () => {
    await fresh();
    await askCode();
    const code = await newestCode();
    const answers = await Promise.all([save(code), save(code, '7391')]);
    assert.deepEqual(answers.map((a) => a.status).sort(), ['invalid', 'set']);
    assert.equal((await mails('withdrawal_pin_changed')).length, 1);
    assert.equal((await row()).wait_until, null);
  });

  await t.test(
    'for 72 hours after the sign-in email moved, a set PIN can’t be replaced; a first one can be set',
    async () => {
      await fresh();
      const changed = new Date();
      const moved = () =>
        q('UPDATE users SET email_changed_at = $1 WHERE id = $2', [
          changed,
          TOBI_USER,
        ]);
      await moved();
      assert.deepEqual(await setPin(), { status: 'set' });
      const until = new Date(changed.getTime() + 72 * HOUR);
      assert.equal((await state()).resetFrom, until.toISOString());
      assert.deepEqual(await askCode(), { status: 'held', until });
      // A code sent before the email moved is no way round it, and isn't spent.
      await q('UPDATE users SET email_changed_at = NULL');
      await askCode();
      const code = await newestCode();
      await moved();
      assert.deepEqual(await save(code, '7391'), { status: 'held', until });
      assert.equal(await said(withdraw(PIN)), 'ok', 'the PIN still works');
      const after = new Date(until.getTime() + 1000);
      assert.equal((await setPin('7391', after)).status, 'reset');
    },
  );

  await t.test('no verified email: no code and no PIN', async () => {
    await fresh();
    await q('UPDATE users SET email_verified_at = NULL');
    assert.deepEqual(await askCode(), { status: 'no_email' });
    assert.deepEqual(await save('123456'), { status: 'no_email' });
  });

  await t.test('closing the account removes the PIN', async () => {
    // No tip this time: an account with a balance can't be closed.
    await database.fresh();
    await switchTo(true);
    await q(
      `UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2`,
      [EMAIL, TOBI_USER],
    );
    await setPin();
    await deleteAccount(db, { userId: TOBI_USER, sealing });
    assert.equal(await database.count('withdrawal_pins'), 0);
    assert.deepEqual(await save('123456'), { status: 'no_email' });
  });
});
