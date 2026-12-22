import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  confirmGift,
  directGiftCollection,
  giftReadBack,
  mailSealing,
  startGift,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Giving phase 2, slice 2 (§5.1): a direct gift is charged on the organisation's own account with
// TipMe's fee, read back with that fee as the expectation, and booked once to the organisation's
// payable. Fake provider only: no test here reaches the payment partner.

const sealing = mailSealing(Buffer.alloc(32, 7));
const WEB = 'http://localhost:3000';
const MERCHANT = 'acct_ada_okafor_1';

function fakeProvider() {
  const calls = { start: [], verify: [] };
  let answer;
  return {
    name: 'fake',
    calls,
    answer: (value) => {
      answer = value;
    },
    async startAccountCheckout(input) {
      calls.start.push(input);
      return {
        providerReference: `fake_${input.giftId}`,
        checkoutUrl: `/pay/${input.giftId}`,
        expiresAt: new Date(Date.now() + 30 * 60_000),
      };
    },
    async verifyTransaction(reference, expectation) {
      calls.verify.push([reference, expectation]);
      return answer;
    },
  };
}

const paid = (extra = {}) => ({
  status: 'succeeded',
  amountMinor: 1_000_000n,
  currency: 'NGN',
  feeMinor: 15_000n,
  method: 'NGN_CARD',
  ...extra,
});

test('direct gifts', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** A verified Free direct organisation whose account at `fake` is ready. */
  const setUp = async () => {
    await database.fresh();
    const org = await seedOrganisation(database.pool, {
      route: 'direct',
      plan: 'free',
      merchantAccount: false,
    });
    const accountId = await seedOrganisationAccount(
      database.pool,
      org.organisationId,
      { provider: 'fake', reference: MERCHANT },
    );
    const [{ slug }] = await q(
      `SELECT slug FROM giving_organisations WHERE id = $1`,
      [org.organisationId],
    );
    const provider = fakeProvider();
    const direct = directGiftCollection(db, provider);
    const collections = { direct, collect: { ...direct, name: 'other' } };
    const start = () =>
      startGift(db, collections, sealing, {
        organisation: slug,
        category: 'offering',
        amountMinor: '1000000',
        totalMinor: '1000000',
        shareContact: false,
        source: 'link',
        idempotencyKey: randomUUID(),
        email: 'giver.example@example.com',
        collectOn: true,
        urls: { webOrigin: WEB },
        receiptTokenOf: (id) => `token-for-${id}-padded-to-twenty`,
      });
    return { org, slug, accountId, provider, collections, start };
  };

  await t.test(
    "a direct gift is charged on the organisation's own account with TipMe's fee",
    async () => {
      const { provider, start } = await setUp();
      const started = await start();
      assert.equal(provider.calls.start.length, 1);
      const call = provider.calls.start[0];
      assert.equal(call.accountReference, MERCHANT);
      assert.equal(call.feeMinor, 30_000n);
      assert.equal(call.giftId, started.giftId);
      assert.equal(call.amountMinor, 1_000_000n);
    },
  );

  await t.test(
    'an organisation that is not ready answers GIVING_NOT_TAKING_GIFTS and the gift keeps no reference',
    async () => {
      const { provider, accountId, collections } = await setUp();
      await q(
        `UPDATE payment_accounts SET status = 'RESTRICTED' WHERE id = $1`,
        [accountId],
      );
      await assert.rejects(
        collections.direct.start({
          giftId: randomUUID(),
          amountMinor: 1_000_000n,
          currency: 'NGN',
          paymentMethods: ['card'],
          successUrl: `${WEB}/gift/x`,
          cancelUrl: `${WEB}/gift/x`,
          idempotencyKey: 'k',
          organisationId: (
            await q(`SELECT id FROM giving_organisations LIMIT 1`)
          )[0].id,
          feeMinor: 30_000n,
        }),
        (error) => error.code === 'GIVING_NOT_TAKING_GIFTS',
      );
      assert.equal(provider.calls.start.length, 0);
    },
  );

  await t.test(
    'a direct read-back passes the gift’s own fee and a mismatch keeps the gift pending',
    async () => {
      const { provider, start } = await setUp();
      const { giftId } = await start();
      const [gift] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [giftId],
      );
      provider.answer({
        status: 'pending',
        collected: true,
        amountMinor: 1_000_000n,
        currency: 'NGN',
        feeMinor: 0n,
      });
      const verify = giftReadBack(db, provider);
      const verified = await verify(gift.provider_reference);
      assert.deepEqual(provider.calls.verify, [
        [gift.provider_reference, { platformFeeMinor: 30_000n }],
      ]);
      const result = await confirmGift(db, {
        giftId,
        verified,
        sealing,
        now: new Date(),
        pendingGraceMs: 60_000,
      });
      assert.equal(result.outcome, 'still_pending');
      const [row] = await q(`SELECT status FROM giving_gifts WHERE id = $1`, [
        giftId,
      ]);
      assert.equal(row.status, 'pending');
      assert.equal(await database.count('ledger_transactions'), 0);
    },
  );

  await t.test(
    'a read-back of a reference no gift holds expects a zero fee',
    async () => {
      const { provider } = await setUp();
      provider.answer(paid());
      await giftReadBack(db, provider)('unknown_reference');
      assert.deepEqual(provider.calls.verify, [
        ['unknown_reference', { platformFeeMinor: 0n }],
      ]);
    },
  );

  await t.test(
    'a real direct gift stores no payment method; a pretend or You collect gift keeps its own',
    async () => {
      const { provider, start } = await setUp();
      const { giftId } = await start();
      const [{ provider_reference: reference }] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [giftId],
      );
      provider.answer(paid());
      const read = giftReadBack(db, provider);
      const verified = await read(reference);
      assert.equal(verified.status, 'succeeded');
      assert.equal('method' in verified, false);
      await confirmGift(db, { giftId, verified, sealing, now: new Date() });
      assert.deepEqual(
        await q(`SELECT status, method FROM giving_gifts WHERE id = $1`, [
          giftId,
        ]),
        [{ status: 'successful', method: null }],
      );
      // A pretend direct gift has always named its method, and still does.
      await q(`UPDATE giving_gifts SET provider = 'mock' WHERE id = $1`, [
        giftId,
      ]);
      assert.equal((await read(reference)).method, 'NGN_CARD');
      await q(`UPDATE giving_gifts SET provider = 'fake' WHERE id = $1`, [
        giftId,
      ]);
      // Storing it is covered in giving-collect-confirm.test.mjs; here, that the read-back names it.
      await q(`UPDATE giving_gifts SET route = 'collect' WHERE id = $1`, [
        giftId,
      ]);
      assert.equal((await read(reference)).method, 'NGN_CARD');
    },
  );

  await t.test(
    "a direct gift paid after its organisation's account was restricted is still booked once",
    async () => {
      const { org, accountId, start } = await setUp();
      const { giftId } = await start();
      await q(
        `UPDATE payment_accounts SET status = 'RESTRICTED' WHERE id = $1`,
        [accountId],
      );
      for (let i = 0; i < 2; i += 1)
        await confirmGift(db, {
          giftId,
          verified: paid(),
          sealing,
          now: new Date(),
        });
      const transactions = await q(
        `SELECT id, operation_type, operation_key FROM ledger_transactions`,
      );
      assert.equal(transactions.length, 1);
      assert.equal(transactions[0].operation_type, 'gift_payment');
      assert.equal(transactions[0].operation_key, `gift_payment.${giftId}`);
      const entries = await q(
        `SELECT a.code, e.side, e.amount_minor::text AS amount, e.organisation_id
           FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
          WHERE e.transaction_id = $1 ORDER BY a.code`,
        [transactions[0].id],
      );
      assert.deepEqual(
        entries.find((e) => e.code === 'organisation_payable'),
        {
          code: 'organisation_payable',
          side: 'credit',
          amount: '970000',
          organisation_id: org.organisationId,
        },
      );
      // A new start is refused: the account is no longer ready.
      await assert.rejects(
        start(),
        (error) => error.code === 'GIVING_NOT_TAKING_GIFTS',
      );
    },
  );

  await t.test(
    'matchDirectGift finds a direct gift by reference or by the gift id',
    async () => {
      const { org, start } = await setUp();
      const { giftId } = await start();
      const [{ provider_reference: reference }] = await q(
        `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
        [giftId],
      );
      const { matchDirectGift } = await import('../../dist/index.js');
      const base = { organisationId: org.organisationId };
      const expected = { giftId, providerReference: reference };
      assert.deepEqual(
        await matchDirectGift(db, {
          ...base,
          providerReference: reference,
          operationReference: null,
        }),
        expected,
      );
      assert.deepEqual(
        await matchDirectGift(db, {
          ...base,
          providerReference: null,
          operationReference: giftId,
        }),
        expected,
      );
      assert.equal(
        await matchDirectGift(db, {
          organisationId: randomUUID(),
          providerReference: reference,
          operationReference: giftId,
        }),
        null,
      );
      assert.equal(
        await matchDirectGift(db, {
          ...base,
          providerReference: null,
          operationReference: null,
        }),
        null,
      );
    },
  );
});
