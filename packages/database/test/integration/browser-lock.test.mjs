import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSession,
  mailSealing,
  openBrowserLock,
  requestBrowserUnlockCode,
  requestWithdrawalPinCode,
  resolveSession,
  resolveSessionOrLocked,
  revokeSession,
  setBrowserLock,
  setWithdrawalPin,
  stayOpen,
  browserLockView,
  withdrawalPinState,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { AT_12_NOV_PLAN_FEES, useDatabase } from './helpers.mjs';

// The website's lock (owner, 31 Dec 2026; ADR-0026): a browser that asks for it locks after 15
// minutes away, and the server holds it.

const sealing = mailSealing(Buffer.alloc(32, 7));
const SECRET = 'test-auth-code-secret-at-least-32-chars!';
const TOBI_USER = '00000000-0000-7000-8000-000000007b11';
const EMAIL = 'tobi-lock@example.test';
const PIN = '4826';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

test('the website’s lock', async (t) => {
  const database = await useDatabase(t, AT_12_NOV_PLAN_FEES);
  const { db, pool } = database;
  const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
  const T0 = new Date('2026-12-31T12:00:00.000Z');
  const at = (ms) => new Date(T0.getTime() + ms);

  const switchTo = (key, on) =>
    q(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ($1, $2, 'default', now(), 'Test')
         ON CONFLICT (key) DO UPDATE SET enabled = $2`,
      [key, on],
    );
  const signIn = (now = T0, deviceHash = 'device-a') =>
    createSession(db, {
      userId: TOBI_USER,
      deviceLabel: 'Chrome on macOS',
      deviceHash,
      now,
    });
  const fresh = async () => {
    await database.fresh();
    await q(
      `UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2`,
      [EMAIL, TOBI_USER],
    );
    await switchTo('browser_lock', true);
    await switchTo('withdrawal_pin', true);
    return signIn();
  };
  const mails = async (type) =>
    (await queuedMail(db, sealing, { limit: 100 })).filter(
      (mail) => mail.type === type,
    );
  const setPin = async (pin = PIN, now = T0) => {
    await requestWithdrawalPinCode(db, sealing, {
      userId: TOBI_USER,
      secret: SECRET,
      now,
    });
    return setWithdrawalPin(db, sealing, {
      userId: TOBI_USER,
      code: (await mails('withdrawal_pin_code'))[0].data.code,
      pin,
      secret: SECRET,
      now,
    });
  };
  const lock = (session, on, now = T0) =>
    setBrowserLock(db, {
      userId: TOBI_USER,
      sessionId: session.sessionId,
      on,
      now,
    });
  const open = (session, entry, now) =>
    openBrowserLock(db, sealing, {
      userId: TOBI_USER,
      sessionId: session.sessionId,
      ...entry,
      secret: SECRET,
      now,
    });
  const view = (session, now) =>
    browserLockView(db, {
      userId: TOBI_USER,
      sessionId: session.sessionId,
      now,
    });
  const locked = async (session, now) =>
    (await resolveSessionOrLocked(db, session.token, now))?.locked;
  /** The refusal's code and detail, or the answer. */
  const said = (promise) =>
    promise.catch((error) =>
      error.detail ? `${error.code}:${error.detail}` : error.code,
    );

  await t.test('no browser is locked unless it asked to be', async () => {
    const session = await fresh();
    assert.equal(await locked(session, at(3 * HOUR)), false);
    assert.ok(await resolveSession(db, session.token, at(3 * HOUR)));
    assert.equal((await view(session, T0)).on, false);
  });

  await t.test(
    'after 15 minutes away it is locked, and nothing that asks for a session gets one',
    async () => {
      const session = await fresh();
      assert.deepEqual(await lock(session, true), { status: 'ok' });
      assert.equal(await locked(session, at(15 * MINUTE - 1)), false);
      assert.ok(await resolveSession(db, session.token, at(15 * MINUTE - 1)));
      assert.equal(await locked(session, at(15 * MINUTE)), true);
      assert.equal(
        await resolveSession(db, session.token, at(15 * MINUTE)),
        null,
        'every other reader of a session is told there is none',
      );
      // Asking does not wake it.
      assert.equal(await locked(session, at(16 * MINUTE)), true);
    },
  );

  await t.test('only the browser that asked is locked', async () => {
    const session = await fresh();
    const other = await signIn(T0, 'device-b');
    await lock(session, true);
    assert.equal(await locked(session, at(HOUR)), true);
    assert.equal(await locked(other, at(HOUR)), false);
  });

  await t.test(
    'using it keeps it open; once locked, use does not open it',
    async () => {
      const session = await fresh();
      const stay = (now) => stayOpen(db, { sessionId: session.sessionId, now });
      assert.equal(await stay(T0), 'off', 'nothing to keep open');
      assert.equal(await locked(session, at(HOUR)), false, 'and none begun');
      await lock(session, true);
      assert.equal(await stay(at(10 * MINUTE)), 'open');
      assert.equal(await locked(session, at(24 * MINUTE)), false);
      assert.equal(await locked(session, at(25 * MINUTE)), true);
      assert.equal(await stay(at(25 * MINUTE)), 'locked');
      assert.equal(await locked(session, at(26 * MINUTE)), true);
    },
  );

  await t.test('turned off, it never locks', async () => {
    const session = await fresh();
    await lock(session, true);
    await lock(session, false, at(MINUTE));
    assert.equal(await locked(session, at(5 * HOUR)), false);
  });

  await t.test(
    'the switch off: it can’t be turned on, and a locked browser opens',
    async () => {
      const session = await fresh();
      await lock(session, true);
      await switchTo('browser_lock', false);
      assert.equal(await locked(session, at(HOUR)), false);
      assert.ok(await resolveSession(db, session.token, at(HOUR)));
      assert.deepEqual(await lock(session, true), { status: 'off' });
      assert.equal(await view(session, at(HOUR)), null);
      assert.equal(
        await stayOpen(db, { sessionId: session.sessionId, now: at(HOUR) }),
        'off',
      );
    },
  );

  await t.test(
    'an account with no confirmed email can’t turn it on',
    async () => {
      const session = await fresh();
      await q('UPDATE users SET email_verified_at = NULL WHERE id = $1', [
        TOBI_USER,
      ]);
      assert.deepEqual(await lock(session, true), { status: 'no_email' });
      assert.equal(await locked(session, at(HOUR)), false);
    },
  );

  await t.test('the PIN opens it for another 15 minutes', async () => {
    const session = await fresh();
    await setPin();
    await lock(session, true);
    assert.deepEqual(await view(session, at(HOUR)), {
      on: true,
      locked: true,
      who: '@tobi',
      pin: 'ready',
    });
    assert.equal(await open(session, { pin: PIN }, at(HOUR)), 'open');
    assert.equal(await locked(session, at(HOUR + 15 * MINUTE - 1)), false);
    assert.equal(await locked(session, at(HOUR + 15 * MINUTE)), true);
  });

  await t.test(
    'wrong PINs share the withdrawal PIN’s five tries, and the fifth locks both',
    async () => {
      const session = await fresh();
      await setPin();
      await lock(session, true);
      const tryPin = (pin) => said(open(session, { pin }, at(HOUR)));
      for (const left of [4, 3, 2, 1])
        assert.equal(await tryPin('1357'), `WITHDRAWAL_PIN_WRONG:${left}`);
      assert.equal(
        (await withdrawalPinState(db, { userId: TOBI_USER })).triesLeft,
        1,
      );
      assert.equal(await tryPin('1357'), 'WITHDRAWAL_PIN_LOCKED');
      assert.equal(await tryPin(PIN), 'WITHDRAWAL_PIN_LOCKED');
      assert.equal(await locked(session, at(HOUR)), true);
      assert.equal((await view(session, at(HOUR))).pin, 'locked');
      assert.equal(
        (await withdrawalPinState(db, { userId: TOBI_USER })).locked,
        true,
      );
      assert.equal((await mails('withdrawal_pin_locked')).length, 1);
    },
  );

  await t.test(
    'tries that arrive together are counted one by one',
    async () => {
      const session = await fresh();
      await setPin();
      await lock(session, true);
      const answers = await Promise.all(
        Array.from({ length: 8 }, () =>
          said(open(session, { pin: '1357' }, at(HOUR))),
        ),
      );
      assert.deepEqual(answers.sort(), [
        'WITHDRAWAL_PIN_LOCKED',
        'WITHDRAWAL_PIN_LOCKED',
        'WITHDRAWAL_PIN_LOCKED',
        'WITHDRAWAL_PIN_LOCKED',
        'WITHDRAWAL_PIN_WRONG:1',
        'WITHDRAWAL_PIN_WRONG:2',
        'WITHDRAWAL_PIN_WRONG:3',
        'WITHDRAWAL_PIN_WRONG:4',
      ]);
    },
  );

  await t.test(
    'an open browser is never told whether a PIN is right',
    async () => {
      const session = await fresh();
      await setPin();
      assert.equal(await open(session, { pin: '1357' }, T0), 'open');
      await lock(session, true);
      assert.equal(await open(session, { pin: '1357' }, at(MINUTE)), 'open');
      assert.equal(
        (await withdrawalPinState(db, { userId: TOBI_USER })).triesLeft,
        5,
        'nothing was judged',
      );
      assert.equal(await locked(session, at(15 * MINUTE)), true);
    },
  );

  await t.test(
    'a replaced PIN opens the browser while withdrawals still wait',
    async () => {
      const session = await fresh();
      await setPin('5937');
      await setPin(PIN, at(MINUTE));
      await lock(session, true);
      assert.equal(await open(session, { pin: PIN }, at(HOUR)), 'open');
    },
  );

  await t.test(
    'no PIN, or its switch off: no PIN opens it, an emailed code does',
    async () => {
      const session = await fresh();
      await lock(session, true);
      assert.equal((await view(session, at(HOUR))).pin, 'none');
      assert.equal(
        await said(open(session, { pin: PIN }, at(HOUR))),
        'WITHDRAWAL_PIN_NOT_SET',
      );
      await setPin();
      await switchTo('withdrawal_pin', false);
      assert.equal((await view(session, at(HOUR))).pin, 'none');
      assert.equal(
        await said(open(session, { pin: PIN }, at(HOUR))),
        'WITHDRAWAL_PIN_NOT_SET',
      );
      assert.equal(await locked(session, at(HOUR)), true);
    },
  );

  await t.test(
    'the emailed code opens it once, and is for nothing else',
    async () => {
      const session = await fresh();
      await setPin();
      await lock(session, true);
      const ask = (now) =>
        requestBrowserUnlockCode(db, sealing, {
          userId: TOBI_USER,
          secret: SECRET,
          now,
        });
      assert.deepEqual(await ask(at(HOUR)), { status: 'sent' });
      const [mail] = await mails('browser_unlock_code');
      const { code } = mail.data;
      const wrong = code === '123456' ? '654321' : '123456';
      assert.equal(
        await open(session, { emailCode: wrong }, at(HOUR)),
        'invalid',
      );
      assert.equal(await locked(session, at(HOUR)), true);
      // Not a PIN code.
      const pin = await setWithdrawalPin(db, sealing, {
        userId: TOBI_USER,
        code,
        pin: PIN,
        secret: SECRET,
        now: at(HOUR),
      });
      assert.equal(pin.status, 'invalid');
      assert.equal(await open(session, { emailCode: code }, at(HOUR)), 'open');
      assert.equal(await locked(session, at(HOUR)), false);
      // Spent.
      assert.notEqual(
        await open(session, { emailCode: code }, at(HOUR + 20 * MINUTE)),
        'open',
      );
      assert.equal(await locked(session, at(HOUR + 20 * MINUTE)), true);
    },
  );

  await t.test('a code can’t open a browser that was signed out', async () => {
    const session = await fresh();
    await lock(session, true);
    await requestBrowserUnlockCode(db, sealing, {
      userId: TOBI_USER,
      secret: SECRET,
      now: at(HOUR),
    });
    const { code } = (await mails('browser_unlock_code'))[0].data;
    await revokeSession(db, {
      userId: TOBI_USER,
      sessionId: session.sessionId,
    });
    assert.equal(
      await open(session, { emailCode: code }, at(HOUR)),
      'signed_out',
    );
    assert.equal(
      await resolveSessionOrLocked(db, session.token, at(HOUR)),
      null,
    );
  });

  await t.test(
    'signing in again in the same browser keeps the lock on, open to begin with',
    async () => {
      const session = await fresh();
      await lock(session, true);
      const again = await signIn(at(HOUR));
      assert.equal(await locked(again, at(HOUR)), false);
      assert.equal(await locked(again, at(HOUR + 15 * MINUTE)), true);
      const elsewhere = await signIn(at(HOUR), 'device-b');
      assert.equal(await locked(elsewhere, at(3 * HOUR)), false);
      // Turned off, it stays off.
      await lock(again, false, at(HOUR + MINUTE));
      const third = await signIn(at(2 * HOUR));
      assert.equal(await locked(third, at(4 * HOUR)), false);
    },
  );

  await t.test(
    'a login with no page is named by its hidden email',
    async () => {
      await fresh();
      const nopage = '00000000-0000-7000-8000-00000000aa01';
      await q(
        `INSERT INTO users (id, email, email_verified_at) VALUES ($1, 'binta@example.test', now())`,
        [nopage],
      );
      const session = await createSession(db, {
        userId: nopage,
        deviceLabel: 'Browser',
        now: T0,
      });
      const of = { userId: nopage, sessionId: session.sessionId };
      await setBrowserLock(db, { ...of, on: true, now: T0 });
      assert.deepEqual(await browserLockView(db, { ...of, now: at(HOUR) }), {
        on: true,
        locked: true,
        who: 'b•••@example.test',
        pin: 'none',
      });
    },
  );
});
