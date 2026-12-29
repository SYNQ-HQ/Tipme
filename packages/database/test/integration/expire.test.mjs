import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  claimAttemptStart,
  createPaymentIntent,
  createQuote,
  expireStaleTips,
  markAttemptInitiated,
  markAttemptUnknown,
  reconcileAttempts,
  recordProviderEvent,
} from '../../dist/index.js';
import { useDatabase } from './helpers.mjs';

/** A provider whose answers the test sets per reference; counts every question. */
const fakeProvider = () => {
  const answers = new Map();
  const started = new Map();
  const asked = [];
  return {
    name: 'mock',
    asked,
    answer: (reference, status) => answers.set(reference, status),
    /** The provider did start this attempt's payment, but TipMe never heard back. */
    started: (attemptId, reference) => started.set(attemptId, reference),
    async findPayment(attemptId) {
      asked.push(`attempt:${attemptId}`);
      const reference = started.get(attemptId);
      return reference ? { providerReference: reference } : null;
    },
    async verifyTransaction(reference) {
      asked.push(reference);
      return {
        status: answers.get(reference) ?? 'pending',
        amountMinor: 200000n,
        currency: 'NGN',
        feeMinor: 1500n,
      };
    },
  };
};

test('stale tip expiry', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const q = (sql, params) =>
    database.pool.query(sql, params).then((r) => r.rows);
  const quoteTime = new Date('2026-10-18T10:00:00Z');
  // Quotes live 15 minutes. The provider is asked 15 minutes after that; a page it still calls open
  // (pending) is given up on only an hour after the quote ended, when no page can still be open.
  const askedNow = new Date(quoteTime.getTime() + 31 * 60_000);
  const staleNow = new Date(quoteTime.getTime() + 76 * 60_000);
  const freshNow = new Date(quoteTime.getTime() + 29 * 60_000);
  const initiatedTip = async () => {
    const { quoteId } = await createQuote(database.db, {
      handle: 'ada',
      tipMinor: 200000n,
      currency: 'NGN',
      now: quoteTime,
    });
    const intent = await createPaymentIntent(database.db, {
      quoteId,
      idempotencyKey: randomUUID(),
      now: quoteTime,
    });
    const reference = `mock_pay_${randomUUID()}`;
    await markAttemptInitiated(database.db, {
      attemptId: intent.attemptId,
      provider: 'mock',
      providerReference: reference,
    });
    return { ...intent, reference };
  };
  // A tip whose payment start timed out: the attempt is CREATED with no provider reference.
  const unstartedTip = async () => {
    const { quoteId } = await createQuote(database.db, {
      handle: 'ada',
      tipMinor: 200000n,
      currency: 'NGN',
      now: quoteTime,
    });
    return createPaymentIntent(database.db, {
      quoteId,
      idempotencyKey: randomUUID(),
      now: quoteTime,
    });
  };
  const statuses = async ({ tipId, attemptId }) => ({
    tip: (await q('SELECT status FROM tips WHERE id = $1', [tipId]))[0].status,
    attempt: (
      await q('SELECT status FROM payment_attempts WHERE id = $1', [attemptId])
    )[0].status,
  });

  await t.test(
    'an unpaid stale tip is cancelled after asking the provider',
    async () => {
      const tip = await initiatedTip();
      const provider = fakeProvider();
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      // The cancelled tip's id, so the worker can tell its receipt.
      assert.deepEqual(result, {
        expired: 1,
        paid: 0,
        errors: 0,
        expiredTipIds: [tip.tipId],
      });
      assert.deepEqual(provider.asked, [tip.reference]);
      assert.deepEqual(await statuses(tip), {
        tip: 'CANCELLED',
        attempt: 'EXPIRED',
      });
      const transitions = await q(
        `SELECT entity_type, from_status, to_status FROM status_transitions
         WHERE entity_id = ANY($1) AND cause = 'expiry' ORDER BY entity_type::text`,
        [[tip.tipId, tip.attemptId]],
      );
      assert.deepEqual(
        transitions.map((row) => [
          row.entity_type,
          row.from_status,
          row.to_status,
        ]),
        [
          ['attempt', 'INITIATED', 'EXPIRED'],
          ['tip', 'AWAITING_PAYMENT', 'CANCELLED'],
        ],
      );
      const again = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      assert.deepEqual(again, {
        expired: 0,
        paid: 0,
        errors: 0,
        expiredTipIds: [],
      });
    },
  );

  await t.test(
    'a tip whose payment page may still be open is asked about, never cancelled',
    async () => {
      await database.fresh();
      const tip = await initiatedTip();
      const provider = fakeProvider();
      const run = (now) => expireStaleTips({ db: database.db, provider, now });
      const lastOpen = new Date(quoteTime.getTime() + 74 * 60_000);
      for (const now of [askedNow, lastOpen])
        assert.deepEqual(await run(now), {
          expired: 0,
          paid: 0,
          errors: 0,
          expiredTipIds: [],
        });
      assert.deepEqual(provider.asked, [tip.reference, tip.reference]);
      assert.deepEqual(await statuses(tip), {
        tip: 'AWAITING_PAYMENT',
        attempt: 'INITIATED',
      });
      // Paid in its last minutes: booked, as any other tip.
      provider.answer(tip.reference, 'succeeded');
      assert.equal((await run(lastOpen)).paid, 1);
      assert.equal((await statuses(tip)).tip, 'SUCCEEDED');
    },
  );

  await t.test(
    'a page the provider says ended unpaid cancels its tip at once',
    async () => {
      await database.fresh();
      const tip = await initiatedTip();
      const provider = {
        ...fakeProvider(),
        verifyTransaction: async () => ({
          status: 'failed',
          ended: true,
          amountMinor: 200000n,
          currency: 'NGN',
          feeMinor: 0n,
        }),
      };
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: askedNow,
      });
      assert.equal(result.expired, 1);
      assert.deepEqual(await statuses(tip), {
        tip: 'CANCELLED',
        attempt: 'EXPIRED',
      });
    },
  );

  await t.test(
    'reconciliation leaves a tip whose page ended unpaid to be cancelled; a declined one fails',
    async () => {
      const answering = (ended) => ({
        environment: 'sandbox',
        verifyTransaction: async () => ({
          status: 'failed',
          ...(ended ? { ended: true } : {}),
          amountMinor: 200000n,
          currency: 'NGN',
          feeMinor: 0n,
        }),
      });
      for (const [ended, tipStatus, attempt] of [
        [true, 'AWAITING_PAYMENT', 'INITIATED'],
        [false, 'FAILED', 'VERIFIED_FAILED'],
      ]) {
        await database.fresh();
        const tip = await initiatedTip();
        await reconcileAttempts({
          db: database.db,
          provider: answering(ended),
          now: new Date(Date.now() + 60_000),
          minAgeMs: 0,
        });
        assert.deepEqual(await statuses(tip), { tip: tipStatus, attempt });
      }
    },
  );

  // A provider that can't look a payment up by TipMe's own id, as the real partner.
  const cannotLookUp = () => {
    const provider = fakeProvider();
    return {
      ...provider,
      capabilities: { lookupByOperationReference: false },
      async findPayment(attemptId) {
        provider.asked.push(`attempt:${attemptId}`);
        throw new Error('no lookup');
      },
    };
  };

  await t.test(
    'a tip whose payment was never opened expires, though the provider has no lookup',
    async () => {
      await database.fresh();
      const tip = await unstartedTip();
      const provider = cannotLookUp();
      const run = (now) => expireStaleTips({ db: database.db, provider, now });
      assert.equal((await run(freshNow)).expired, 0);
      assert.deepEqual(await run(askedNow), {
        expired: 1,
        paid: 0,
        errors: 0,
        expiredTipIds: [tip.tipId],
      });
      assert.deepEqual(provider.asked, []);
      assert.deepEqual(await statuses(tip), {
        tip: 'CANCELLED',
        attempt: 'EXPIRED',
      });
    },
  );

  await t.test(
    'a tip whose opening was claimed is left alone: it may have been paid',
    async () => {
      for (const status of ['STARTING', 'UNKNOWN']) {
        await database.fresh();
        const tip = await unstartedTip();
        const claim = await claimAttemptStart(database.db, {
          attemptId: tip.attemptId,
          provider: 'bachs',
          now: quoteTime,
        });
        assert.equal(claim.outcome, 'claimed');
        if (status === 'UNKNOWN')
          await markAttemptUnknown(database.db, {
            attemptId: tip.attemptId,
            provider: 'bachs',
          });
        const provider = cannotLookUp();
        const result = await expireStaleTips({
          db: database.db,
          provider,
          now: staleNow,
        });
        assert.equal(result.expired, 0);
        assert.deepEqual(await statuses(tip), {
          tip: 'AWAITING_PAYMENT',
          attempt: status,
        });
      }
    },
  );

  await t.test(
    'a tip opened while the expiry run was working is not cancelled',
    async () => {
      await database.fresh();
      const tip = await unstartedTip();
      const client = await database.pool.connect();
      let run;
      try {
        await client.query('BEGIN');
        await client.query(
          `UPDATE payment_attempts SET status = 'INITIATED', provider = 'bachs',
                  provider_reference = 'platform:cs_late' WHERE id = $1`,
          [tip.attemptId],
        );
        // The run reads the tip as never opened, then waits for the opening's row.
        run = expireStaleTips({
          db: database.db,
          provider: cannotLookUp(),
          now: staleNow,
        });
        for (;;) {
          const [{ waiting }] = await q(
            `SELECT count(*)::int AS waiting FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
          if (waiting > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await client.query('COMMIT');
      } finally {
        client.release();
      }
      const result = await run;
      assert.equal(result.expired, 0);
      assert.equal((await statuses(tip)).attempt, 'INITIATED');
    },
  );

  await t.test(
    'a stale tip the provider says was paid is never cancelled',
    async () => {
      await database.fresh();
      const tip = await initiatedTip();
      const provider = fakeProvider();
      provider.answer(tip.reference, 'succeeded');
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      assert.deepEqual(result, {
        expired: 0,
        paid: 1,
        errors: 0,
        expiredTipIds: [],
      });
      assert.deepEqual(await statuses(tip), {
        tip: 'SUCCEEDED',
        attempt: 'VERIFIED_SUCCEEDED',
      });
    },
  );

  await t.test(
    'a tip whose payment start timed out is looked up by its own id, and recorded as paid if it was',
    async () => {
      await database.fresh();
      const tip = await unstartedTip();
      const provider = fakeProvider();
      const reference = `mock_pay_${randomUUID()}`;
      provider.started(tip.attemptId, reference);
      provider.answer(reference, 'succeeded');
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      assert.deepEqual(result, {
        expired: 0,
        paid: 1,
        errors: 0,
        expiredTipIds: [],
      });
      assert.deepEqual(provider.asked, [`attempt:${tip.attemptId}`, reference]);
      assert.deepEqual(await statuses(tip), {
        tip: 'SUCCEEDED',
        attempt: 'VERIFIED_SUCCEEDED',
      });
      const [row] = await q(
        'SELECT provider, provider_reference FROM payment_attempts WHERE id = $1',
        [tip.attemptId],
      );
      assert.deepEqual(row, {
        provider: 'mock',
        provider_reference: reference,
      });
    },
  );

  await t.test(
    'a tip whose payment the provider never received is cancelled only after asking',
    async () => {
      await database.fresh();
      const tip = await unstartedTip();
      const provider = fakeProvider();
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      assert.deepEqual(result, {
        expired: 1,
        paid: 0,
        errors: 0,
        expiredTipIds: [tip.tipId],
      });
      assert.deepEqual(provider.asked, [`attempt:${tip.attemptId}`]);
      assert.deepEqual(await statuses(tip), {
        tip: 'CANCELLED',
        attempt: 'EXPIRED',
      });
    },
  );

  await t.test(
    'a tip whose start cannot be looked up stays as it was',
    async () => {
      await database.fresh();
      const tip = await unstartedTip();
      const provider = {
        ...fakeProvider(),
        async findPayment() {
          throw new Error('timeout');
        },
      };
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      assert.deepEqual(result, {
        expired: 0,
        paid: 0,
        errors: 1,
        expiredTipIds: [],
      });
      assert.deepEqual(await statuses(tip), {
        tip: 'AWAITING_PAYMENT',
        attempt: 'CREATED',
      });
    },
  );

  await t.test('a tip within the grace period is untouched', async () => {
    await database.fresh();
    const tip = await initiatedTip();
    const provider = fakeProvider();
    const result = await expireStaleTips({
      db: database.db,
      provider,
      now: freshNow,
    });
    assert.deepEqual(result, {
      expired: 0,
      paid: 0,
      errors: 0,
      expiredTipIds: [],
    });
    assert.deepEqual(provider.asked, []);
    assert.deepEqual(await statuses(tip), {
      tip: 'AWAITING_PAYMENT',
      attempt: 'INITIATED',
    });
  });

  await t.test(
    'a provider failure leaves the tip alone and is counted',
    async () => {
      await database.fresh();
      const tip = await initiatedTip();
      const provider = {
        async verifyTransaction() {
          throw new Error('timeout');
        },
      };
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      assert.deepEqual(result, {
        expired: 0,
        paid: 0,
        errors: 1,
        expiredTipIds: [],
      });
      assert.deepEqual(await statuses(tip), {
        tip: 'AWAITING_PAYMENT',
        attempt: 'INITIATED',
      });
    },
  );

  await t.test(
    'minor: checks that keep failing cannot starve newer expiries',
    async () => {
      await database.fresh();
      const stuck = await initiatedTip();
      const later = await initiatedTip();
      const provider = {
        async verifyTransaction(reference) {
          if (reference === stuck.reference) throw new Error('timeout');
          return {
            status: 'pending',
            amountMinor: 0n,
            currency: 'NGN',
            feeMinor: 0n,
          };
        },
      };
      const first = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
        limit: 1,
      });
      assert.deepEqual(first, {
        expired: 0,
        paid: 0,
        errors: 1,
        expiredTipIds: [],
      });
      // The failed check moves to the back of the queue, so the next run reaches the other tip.
      const second = await expireStaleTips({
        db: database.db,
        provider,
        now: new Date(staleNow.getTime() + 1000),
        limit: 1,
      });
      assert.deepEqual(second, {
        expired: 1,
        paid: 0,
        errors: 0,
        expiredTipIds: [later.tipId],
      });
      assert.deepEqual(await statuses(later), {
        tip: 'CANCELLED',
        attempt: 'EXPIRED',
      });
    },
  );

  await t.test(
    'a late verified success after expiry is flagged as a conflict',
    async () => {
      await database.fresh();
      const tip = await initiatedTip();
      await expireStaleTips({
        db: database.db,
        provider: fakeProvider(),
        now: staleNow,
      });
      const late = await recordProviderEvent(database.db, {
        provider: 'mock',
        providerEventId: `evt_${randomUUID()}`,
        eventType: 'payment.succeeded',
        attemptId: tip.attemptId,
        providerReference: tip.reference,
        amountMinor: 200000n,
        currency: 'NGN',
        providerFeeMinor: 1500n,
        signatureVerified: true,
        payload: {},
      });
      assert.equal(late.outcome, 'conflict');
      assert.deepEqual(await statuses(tip), {
        tip: 'CANCELLED',
        attempt: 'EXPIRED',
      });
      const flagged = await q(
        `SELECT dedupe_key FROM outbox_events WHERE event_type = 'payment.conflict'`,
      );
      assert.equal(flagged.length, 1);
      assert.match(
        flagged[0].dedupe_key,
        new RegExp(`^payment\\.conflict\\.${tip.attemptId}`),
      );
    },
  );

  await t.test('a booked tip keeps the method', async () => {
    const booked = async (method) => {
      await database.fresh();
      const tip = await initiatedTip();
      const provider = fakeProvider();
      provider.answer(tip.reference, 'succeeded');
      const verify = provider.verifyTransaction;
      provider.verifyTransaction = async (reference) => ({
        ...(await verify(reference)),
        ...(method ? { method } : {}),
      });
      const result = await expireStaleTips({
        db: database.db,
        provider,
        now: staleNow,
      });
      assert.equal(result.paid, 1);
      const [attempt] = await q(
        'SELECT method FROM payment_attempts WHERE id = $1',
        [tip.attemptId],
      );
      const postings = await q(
        `SELECT a.code, a.kind, e.side, e.amount_minor, e.currency
           FROM ledger_entries e
           JOIN ledger_transactions x ON x.id = e.transaction_id
           JOIN ledger_accounts a ON a.id = e.account_id
          WHERE x.operation_key = $1
          ORDER BY a.code, e.side, e.amount_minor`,
        [`payment.${tip.attemptId}`],
      );
      return { method: attempt.method, postings };
    };
    const byTransfer = await booked('NGN_BANK_TRANSFER');
    assert.equal(byTransfer.method, 'bank_transfer');
    const unnamed = await booked(undefined);
    assert.equal(unnamed.method, null);
    assert.ok(unnamed.postings.length > 0);
    assert.deepEqual(unnamed.postings, byTransfer.postings);
  });
});
