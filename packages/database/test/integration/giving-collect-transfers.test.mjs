import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  bookGiftPayment,
  collectTransferForStaff,
  holdCollectTransfer,
  openIssue,
  organisationHeld,
  recordReviewTransferPaid,
  retryCollectTransfer,
  releaseWaitingTransfers,
  runCollectTransfers,
} from '../../dist/index.js';
import {
  seedGift,
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from './giving-fixtures.mjs';
import { ADA, useDatabase } from './helpers.mjs';

const { createMockProvider } = await import('../../../payments/dist/index.js');
const { Redis } = createRequire(
  new URL('../../../payments/package.json', import.meta.url),
)('ioredis');

// Giving phase 2, slice 3a (plan Task 8): a You collect gift's transfer to its organisation is
// scheduled once, and released after the organisation's wait or at a switch to direct. Pretend
// provider only: nothing here reaches the payment partner.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test('gift transfers', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** A You collect organisation with a matched mock bank, defaults. */
  const setUp = async ({
    bank = true,
    route = 'collect',
    fresh = true,
  } = {}) => {
    if (fresh) await database.fresh();
    const org = await seedOrganisation(database.pool, { route });
    if (bank) await seedOrganisationBank(database.pool, org.organisationId);
    return org;
  };

  /** A verified collect gift at 3% (fee_minor and organisation_minor snapshotted), not yet booked. */
  const gift = async (org, naira, { createdAt = new Date() } = {}) => {
    const amountMinor = BigInt(naira) * 100n;
    const feeMinor = (amountMinor * 3n) / 100n;
    const { giftId } = await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.tithe,
      amountMinor,
      createdAt,
    });
    await q(
      `UPDATE giving_gifts SET route = 'collect', fee_bps = 300, fee_minor = $2,
              organisation_minor = $3, charge_reference = 'ch_' || id::text WHERE id = $1`,
      [giftId, String(feeMinor), String(amountMinor - feeMinor)],
    );
    return {
      id: giftId,
      organisationId: org.organisationId,
      route: 'collect',
      amountMinor,
      currency: 'NGN',
      feeMinor,
      organisationMinor: amountMinor - feeMinor,
    };
  };

  const book = (g) => db.transaction((tx) => bookGiftPayment(tx, g, 0n));
  const shares = (organisationId) =>
    q(
      `SELECT c.*, g.verified_at,
              extract(epoch FROM (c.release_after - g.verified_at))::int AS wait_seconds
         FROM collect_transfers c JOIN giving_gifts g ON g.id = c.gift_id
        WHERE c.organisation_id = $1 ORDER BY g.created_at, c.id`,
      [organisationId],
    );

  await t.test('scheduling a gift transfer twice makes one row', async () => {
    const org = await setUp();
    const g = await gift(org, 6_000);
    await book(g);
    await book(g);
    const rows = await shares(org.organisationId);
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.kind, 'share');
    assert.equal(row.gift_id, g.id);
    assert.equal(row.idempotency_key, `tipme-gift-transfer-${g.id}`);
    assert.equal(row.amount_minor, String(g.organisationMinor));
    assert.equal(row.status, 'waiting');
    assert.equal(row.provider, 'mock');
    assert.equal(row.environment, 'sandbox');
    assert.equal(row.charge_reference, `ch_${g.id}`);
    assert.equal(row.tip_id, null);
    assert.equal(row.profile_id, null);
  });

  await t.test(
    'a Bachs gift takes its receive-only account’s environment, and refuses to guess',
    async () => {
      const org = await setUp();
      const bachsGift = async () => {
        const g = await gift(org, 6_000);
        await q(`UPDATE giving_gifts SET provider = 'bachs' WHERE id = $1`, [
          g.id,
        ]);
        return g;
      };
      const environmentOfBachsShare = async (g) =>
        (await shares(org.organisationId)).find((row) => row.gift_id === g.id)
          ?.environment;
      // No receive-only account on Bachs: no environment to take, and never a sandbox guess.
      const orphan = await bachsGift();
      await assert.rejects(book(orphan), /environment/);
      assert.equal(await environmentOfBachsShare(orphan), undefined);
      // One account, live: the share is live.
      await seedOrganisationAccount(database.pool, org.organisationId, {
        provider: 'bachs',
        environment: 'live',
        receiveOnly: true,
      });
      const live = await bachsGift();
      await book(live);
      assert.equal(await environmentOfBachsShare(live), 'live');
      // Accounts in both environments: undecidable, so refused rather than picked.
      await seedOrganisationAccount(database.pool, org.organisationId, {
        provider: 'bachs',
        environment: 'sandbox',
        receiveOnly: true,
      });
      const both = await bachsGift();
      await assert.rejects(book(both), /environment/);
      assert.equal(await environmentOfBachsShare(both), undefined);
    },
  );

  await t.test(
    'a Bachs gift takes the environment it was paid in first; one that can’t be decided is logged with its id',
    async (t) => {
      const org = await setUp();
      const bachsGift = async () => {
        const g = await gift(org, 6_000);
        await q(`UPDATE giving_gifts SET provider = 'bachs' WHERE id = $1`, [
          g.id,
        ]);
        return g;
      };
      const environmentOfBachsShare = async (g) =>
        (await shares(org.organisationId)).find((row) => row.gift_id === g.id)
          ?.environment;
      // No receive-only account at all: the payment's own environment decides.
      const paidInSandbox = await bachsGift();
      await db.transaction((tx) =>
        bookGiftPayment(tx, paidInSandbox, 0n, 'sandbox'),
      );
      assert.equal(await environmentOfBachsShare(paidInSandbox), 'sandbox');
      // It wins over the account lookup: a gift paid live is sent live, whatever the accounts say.
      await seedOrganisationAccount(database.pool, org.organisationId, {
        provider: 'bachs',
        environment: 'sandbox',
        receiveOnly: true,
      });
      const paidLive = await bachsGift();
      await db.transaction((tx) => bookGiftPayment(tx, paidLive, 0n, 'live'));
      assert.equal(await environmentOfBachsShare(paidLive), 'live');
      // Neither the payment nor one account says: still refused, and the refusal is visible, at
      // error level and naming the gift, not only an exception a caller may swallow.
      await seedOrganisationAccount(database.pool, org.organisationId, {
        provider: 'bachs',
        environment: 'live',
        receiveOnly: true,
      });
      const logged = t.mock.method(console, 'error', () => {});
      const undecided = await bachsGift();
      await assert.rejects(book(undecided), /environment/);
      assert.equal(await environmentOfBachsShare(undecided), undefined);
      const lines = logged.mock.calls.map((call) =>
        JSON.parse(call.arguments[0]),
      );
      assert.deepEqual(lines, [
        {
          level: 'error',
          event: 'giving.gift_transfer.environment_undecided',
          giftId: undecided.id,
          provider: 'bachs',
          accountEnvironments: 2,
        },
      ]);
    },
  );

  await t.test('the first ₦200,000 of gifts has no wait', async () => {
    const org = await setUp();
    const first = await gift(org, 150_000);
    await book(first);
    const second = await gift(org, 60_000);
    await book(second);
    const [a, b] = await shares(org.organisationId);
    assert.equal(a.gift_id, first.id);
    assert.equal(a.wait_seconds, 0);
    assert.equal(a.release_after.getTime(), a.verified_at.getTime());
    assert.equal(a.next_try_at.getTime(), a.verified_at.getTime());
    // The gift that crosses the line waits in full.
    assert.equal(b.gift_id, second.id);
    assert.equal(b.wait_seconds, 24 * 3600);
  });

  await t.test('the wait halves per clean gift day', async () => {
    const org = await setUp();
    // The organisation is 5 days old and had a gift on a completed day: one clean day.
    await q(
      `UPDATE giving_organisations SET created_at = now() - interval '5 days' WHERE id = $1`,
      [org.organisationId],
    );
    await seedGift(database.pool, {
      organisationId: org.organisationId,
      categoryId: org.categories.tithe,
      createdAt: new Date(Date.now() - 30 * HOUR),
    });
    const big = await gift(org, 250_000);
    await book(big);
    const [row] = await shares(org.organisationId);
    assert.equal(row.wait_seconds, 12 * 3600);
  });

  await t.test('a gift waits for a checked bank', async () => {
    const org = await setUp({ bank: false });
    const g = await gift(org, 6_000);
    await book(g);
    const later = new Date(Date.now() + 2 * DAY);
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 0);
    assert.equal((await shares(org.organisationId))[0].status, 'waiting');
    // A bank the partner calls usable but whose name is under review is not a checked bank.
    await seedOrganisationBank(database.pool, org.organisationId, {
      nameCheck: 'review',
    });
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 0);
    await q(`UPDATE payout_destinations SET name_check = 'matched'`);
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 1);
    const [row] = await shares(org.organisationId);
    assert.equal(row.status, 'ready');
    assert.equal(row.account_reference, org.organisationId);
  });

  await t.test(
    'a switch to direct releases waiting gifts at once',
    async () => {
      const org = await setUp();
      const staying = await setUp({ fresh: false });
      await book(await gift(org, 250_000));
      await book(await gift(staying, 250_000));
      const now = new Date(Date.now() + HOUR);
      // Still on collect and inside its wait: waiting.
      assert.equal(await releaseWaitingTransfers(db, { now }), 0);
      await q(
        `UPDATE giving_organisations SET giving_route = 'direct' WHERE id = $1`,
        [org.organisationId],
      );
      assert.equal(await releaseWaitingTransfers(db, { now }), 1);
      const [row] = await shares(org.organisationId);
      assert.equal(row.status, 'ready');
      assert.equal(row.account_reference, org.organisationId);
      // The organisation that stayed on collect still waits.
      assert.equal((await shares(staying.organisationId))[0].status, 'waiting');
    },
  );

  await t.test('a gift inside its wait stays waiting on collect', async () => {
    const org = await setUp();
    await book(await gift(org, 250_000));
    const now = new Date(Date.now() + HOUR);
    assert.equal(
      await releaseWaitingTransfers(db, {
        now,
        organisationId: org.organisationId,
      }),
      0,
    );
    assert.equal((await shares(org.organisationId))[0].status, 'waiting');
  });

  await t.test("a suspended organisation's gifts wait", async () => {
    const org = await setUp();
    await book(await gift(org, 6_000));
    await q(
      `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(),
              suspended_reason = 'test' WHERE id = $1`,
      [org.organisationId],
    );
    const later = new Date(Date.now() + 2 * DAY);
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 0);
    await q(
      `UPDATE giving_organisations SET status = 'verified', suspended_at = NULL,
              suspended_reason = NULL WHERE id = $1`,
      [org.organisationId],
    );
    assert.equal(await releaseWaitingTransfers(db, { now: later }), 1);
  });

  await t.test('tip shares release as before', async () => {
    await database.fresh();
    // A verified recipient with a usable bank, and one share waiting past its delay. Foreign keys
    // are skipped as other tests place states.
    const client = await database.pool.connect();
    const tipId = randomUUID();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(
        `UPDATE profiles SET collect_verified_at = now() WHERE id = $1`,
        [ADA],
      );
      await client.query(
        `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
           bank_name, account_last4, status)
         VALUES ($1, $2, 'mock', $3, '058', 'Guaranty Trust Bank', '6789', 'usable')`,
        [randomUUID(), ADA, `dest_${randomUUID().slice(0, 8)}`],
      );
      await client.query(
        `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, provider, environment,
           amount_minor, currency, status, idempotency_key, release_after)
         VALUES ($1, 'share', $2::uuid, $3, 'mock', 'sandbox', 95000, 'NGN', 'waiting',
                 'tipme-collect-' || $2::text, now() + interval '1 hour')`,
        [randomUUID(), tipId, ADA],
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    assert.equal(
      await releaseWaitingTransfers(db, {
        profileId: ADA,
        now: new Date(Date.now() - HOUR),
      }),
      0,
    );
    assert.equal(
      await releaseWaitingTransfers(db, {
        profileId: ADA,
        now: new Date(Date.now() + 2 * HOUR),
      }),
      1,
    );
    const [row] = await q(
      `SELECT status, account_reference FROM collect_transfers WHERE tip_id = $1`,
      [tipId],
    );
    assert.deepEqual(row, { status: 'ready', account_reference: ADA });
  });

  // Task 9: the machine sends, books and reads back a gift's transfer. The pretend partner answers
  // (Redis-backed, a prefix of its own); nothing here reaches the real one.
  const withPartner = async (fn) => {
    const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
    const mock = createMockProvider({
      redis,
      prefix: `g9-${randomUUID().slice(0, 8)}`,
    });
    try {
      return await fn(mock);
    } finally {
      await redis.quit();
    }
  };
  /** A booked gift for a taking organisation, released and ready to send. */
  const readyGift = async (naira = 6_000) => {
    const org = await setUp();
    const g = await gift(org, naira);
    await book(g);
    const now = new Date(Date.now() + HOUR);
    assert.equal(await releaseWaitingTransfers(db, { now }), 1);
    const [row] = await shares(org.organisationId);
    assert.equal(row.status, 'ready');
    return { org, g, row, now };
  };
  const bookings = (rowId) =>
    q(
      `SELECT operation_type, gift_id, tip_id FROM ledger_transactions
        WHERE operation_key = $1`,
      [`collect_transfer.${rowId}`],
    );

  await t.test('a released gift transfer is sent and booked once', () =>
    withPartner(async (mock) => {
      const { org, g, row, now } = await readyGift();
      assert.equal(
        await organisationHeld(db, org.organisationId),
        g.organisationMinor,
      );
      const first = await runCollectTransfers(db, { provider: mock, now });
      assert.equal(first.sent, 1);
      assert.equal(first.paid, 1);
      const [paid] = await shares(org.organisationId);
      assert.equal(paid.status, 'paid');
      assert.ok(paid.paid_at);
      const booked = await bookings(row.id);
      assert.equal(booked.length, 1);
      assert.deepEqual(booked[0], {
        operation_type: 'collect_transfer',
        gift_id: g.id,
        tip_id: null,
      });
      // The held money went to the clearing account: the organisation's held balance is spent.
      assert.equal(await organisationHeld(db, org.organisationId), 0n);
      const second = await runCollectTransfers(db, { provider: mock, now });
      assert.equal(second.sent, 0);
      assert.equal((await bookings(row.id)).length, 1);
    }),
  );

  await t.test(
    'a lost answer is read back by its group, never sent twice',
    () =>
      withPartner(async (mock) => {
        const { org, g, row, now } = await readyGift();
        await mock.markCollectAnswer(row.idempotency_key, 'collect-no-reply');
        const first = await runCollectTransfers(db, { provider: mock, now });
        assert.equal(first.sent, 1);
        assert.equal(first.paid, 0);
        assert.equal((await shares(org.organisationId))[0].status, 'unknown');
        assert.equal((await bookings(row.id)).length, 0);
        // Days later the partner's key is forgotten: the group is read back, not sent again.
        const later = new Date(now.getTime() + 3 * DAY);
        const next = await runCollectTransfers(db, {
          provider: mock,
          now: later,
        });
        assert.equal(next.sent, 0);
        assert.equal(next.paid, 1);
        assert.equal((await shares(org.organisationId))[0].status, 'paid');
        assert.equal((await bookings(row.id)).length, 1);
        const atPartner = await mock.listAccountTransfers(org.organisationId);
        assert.equal(atPartner.length, 1);
        assert.equal(atPartner[0].group, `tipme-gift-transfer-${g.id}`);
        assert.equal(atPartner[0].amountMinor, g.organisationMinor);
      }),
  );

  await t.test('a refused transfer goes to review with the gift named', () =>
    withPartner(async (mock) => {
      const { org, g, row, now } = await readyGift();
      await mock.markCollectAnswer(row.idempotency_key, 'collect-not-found');
      const run = await runCollectTransfers(db, { provider: mock, now });
      assert.equal(run.review, 1);
      const [held] = await shares(org.organisationId);
      assert.equal(held.status, 'review');
      assert.equal(held.review_reason, 'provider');
      assert.ok(held.refused_at);
      const issues = await q(
        `SELECT kind, subject FROM issues WHERE dedupe_key = $1`,
        [`collect_transfer_review.${row.id}`],
      );
      assert.equal(issues.length, 1);
      assert.equal(issues[0].kind, 'collect_transfer_review');
      assert.deepEqual(issues[0].subject, {
        giftId: g.id,
        organisationId: org.organisationId,
      });
      assert.equal((await bookings(row.id)).length, 0);
    }),
  );

  await t.test(
    'two organisations are capped each, and gifts rank with tips',
    () =>
      withPartner(async (mock) => {
        const a = await setUp();
        const b = await setUp({ fresh: false });
        for (const org of [a, b])
          for (let n = 0; n < 3; n += 1) await book(await gift(org, 6_000));
        const now = new Date(Date.now() + HOUR);
        assert.equal(await releaseWaitingTransfers(db, { now }), 6);
        const run = await runCollectTransfers(db, {
          provider: mock,
          now,
          perRecipientPerRun: 2,
        });
        // Two per organisation, not two for everyone: the cap groups by the owner of the money.
        assert.equal(run.paid, 4);
      }),
  );

  await t.test('staff hold, retry and record a gift transfer as paid', () =>
    withPartner(async (mock) => {
      const { org, g, row, now } = await readyGift();
      const staff = await seedUser(database.pool);
      const found = await collectTransferForStaff(db, row.id);
      assert.equal(found.giftId, g.id);
      assert.equal(found.organisationId, org.organisationId);
      assert.equal(
        await holdCollectTransfer(db, { transferId: row.id, now }),
        true,
      );
      assert.equal(
        (await shares(org.organisationId))[0].review_reason,
        'staff',
      );
      assert.equal(
        await retryCollectTransfer(db, { transferId: row.id, now }),
        'ready',
      );
      // The answer is lost; the partner has made it. A person's check left it in review (not a
      // refusal), and staff record it as paid: booked once, the review issue resolved.
      await mock.markCollectAnswer(row.idempotency_key, 'collect-no-reply');
      assert.equal(
        (await runCollectTransfers(db, { provider: mock, now })).paid,
        0,
      );
      await q(
        `UPDATE collect_transfers SET status = 'review', review_reason = 'provider' WHERE id = $1`,
        [row.id],
      );
      await openIssue(db, {
        dedupeKey: `collect_transfer_review.${row.id}`,
        kind: 'collect_transfer_review',
        subject: { giftId: g.id, organisationId: org.organisationId },
        now,
      });
      const [held] = await shares(org.organisationId);
      await db.transaction((tx) =>
        recordReviewTransferPaid(tx, {
          transferId: row.id,
          transferRef: 'tr_by_staff',
          now,
          staffUserId: staff,
          reason: 'The partner shows it paid',
        }),
      );
      const [paid] = await shares(org.organisationId);
      assert.equal(paid.status, 'paid');
      assert.equal(paid.transfer_reference, 'tr_by_staff');
      assert.equal((await bookings(row.id)).length, 1);
      assert.equal(await organisationHeld(db, org.organisationId), 0n);
      const [issue] = await q(
        `SELECT status FROM issues WHERE dedupe_key = $1`,
        [`collect_transfer_review.${row.id}`],
      );
      assert.equal(issue.status, 'resolved');
      assert.equal(held.status, 'review');
    }),
  );
});
