import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import * as ops from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import { useDatabase } from './helpers.mjs';

// An emailed code approves the one thing its email names (28 Dec 2026): the bank account, the
// withdrawal, or closing the account.

const sealing = ops.mailSealing(Buffer.alloc(32, 7));
const secret = 'test-auth-code-secret-at-least-32-chars!';
const [, TOBI] = ops.DEMO_PROFILES;
const userId = TOBI.userId;
const BANK = {
  owner: 'me',
  bankCode: '058',
  accountNumber: '0123456789',
};

test('an emailed code approves only what its email names', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const setUp = async () => {
    await database.fresh();
    await database.pool.query(
      `UPDATE users SET email = 'tobi@example.com', email_verified_at = now() WHERE id = $1`,
      [userId],
    );
  };
  const lastMail = async (type) =>
    (await queuedMail(db, sealing, { limit: 50 })).find((m) => m.type === type);

  await t.test('a bank code saves that account, for that owner', async () => {
    await setUp();
    const asked = await ops.requestPayoutDestinationCode(db, sealing, {
      userId,
      secret,
      bank: { ...BANK, bankName: 'Guaranty Trust Bank' },
    });
    assert.equal(asked.status, 'sent');
    const { data } = await lastMail('payout_destination_code');
    assert.equal(data.bankName, 'Guaranty Trust Bank');
    assert.equal(data.last4, '6789');
    const spend = (bank) =>
      ops.spendPayoutDestinationCode(db, {
        userId,
        secret,
        code: data.code,
        bank,
      });
    assert.equal(
      await spend({ ...BANK, accountNumber: '0123456780' }),
      'invalid',
    );
    assert.equal(await spend({ ...BANK, bankCode: '101' }), 'invalid');
    assert.equal(
      await spend({ ...BANK, owner: { businessId: randomUUID() } }),
      'invalid',
    );
    assert.equal(await spend(BANK), 'ok');
    assert.notEqual(await spend(BANK), 'ok');
  });

  await t.test(
    'a withdrawal code approves that amount, for that organisation',
    async () => {
      await setUp();
      const organisationId = randomUUID();
      const withdrawal = { organisationId, amountMinor: 5_000_000n };
      const asked = await ops.requestGivingWithdrawalCode(db, sealing, {
        userId,
        secret,
        withdrawal,
      });
      assert.equal(asked.status, 'sent');
      const { data } = await lastMail('giving_withdrawal_code');
      assert.equal(data.amountMinor, '5000000');
      const spend = (of) =>
        ops.spendGivingWithdrawalCode(db, {
          userId,
          secret,
          code: data.code,
          withdrawal: of,
        });
      assert.equal(
        await spend({ ...withdrawal, amountMinor: 5_000_001n }),
        'invalid',
      );
      assert.equal(
        await spend({ ...withdrawal, organisationId: randomUUID() }),
        'invalid',
      );
      assert.equal(await spend(withdrawal), 'ok');
    },
  );

  await t.test(
    'the closing code closes the account, stays good while closing is refused, and does nothing else',
    async () => {
      await setUp();
      const asked = await ops.requestAccountCloseCode(db, sealing, {
        userId,
        secret,
      });
      assert.equal(asked.status, 'sent');
      const mail = await lastMail('account_close_code');
      assert.equal(mail.to, 'tobi@example.com');
      const check = (code) =>
        ops.checkAccountCloseCode(db, { userId, secret, code });
      assert.equal(await check(null), 'invalid');
      assert.equal(
        await check(mail.data.code === '000000' ? '000001' : '000000'),
        'invalid',
      );
      assert.equal(await check(mail.data.code), 'ok');
      assert.equal(await check(mail.data.code), 'ok');
      assert.equal(
        await ops.spendPayoutDestinationCode(db, {
          userId,
          secret,
          code: mail.data.code,
          bank: BANK,
        }),
        'invalid',
      );
    },
  );

  await t.test(
    'a code for something else does not close the account',
    async () => {
      await setUp();
      await ops.requestEmailChangeCode(db, sealing, {
        userId,
        email: 'new@example.com',
        secret,
      });
      const { data } = await lastMail('email_change_approval_code');
      assert.equal(
        await ops.checkAccountCloseCode(db, {
          userId,
          secret,
          code: data.code,
        }),
        'invalid',
      );
    },
  );

  await t.test(
    'no proven email: nothing to send, and no code needed',
    async () => {
      await setUp();
      await database.pool.query(
        `UPDATE users SET email_verified_at = NULL WHERE id = $1`,
        [userId],
      );
      assert.deepEqual(
        await ops.requestAccountCloseCode(db, sealing, { userId, secret }),
        { status: 'no_email' },
      );
      assert.equal(
        await ops.checkAccountCloseCode(db, { userId, secret, code: null }),
        'ok',
      );
    },
  );
});
