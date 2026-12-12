import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  confirmGift,
  mailSealing,
  organisationHeld,
  reconcileGifts,
  startGift,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Giving phase 2, slice 1 (plan Task 7): confirming a You collect gift books it once, in the same
// transaction as its status change, as money TipMe holds for the organisation. Fake collections
// only: no test here reaches the payment partner.

const sealing = mailSealing(Buffer.alloc(32, 7));
const WEB = 'http://localhost:3000';
const EMAIL = 'giver.example@example.com';
const MIN = 60_000;
const tokenOf = (giftId) => `token-for-${giftId}-padded-to-twenty`;

/** A collection by hand: answers a checkout per gift, and nothing else. */
function fakeCollection(name = 'mock') {
  return {
    name,
    async start(input) {
      const providerReference = `platform:fake_${input.giftId}`;
      return {
        providerReference,
        checkoutUrl: `/pay/${providerReference}`,
        expiresAt: new Date(Date.now() + 30 * MIN),
      };
    },
    async verify() {
      throw new Error('this test passes every read-back itself');
    },
  };
}

/** The partner's read-back of a paid ₦6,000 gift: ₦90 taken, charge `ch_1`. */
const paid = (extra = {}) => ({
  status: 'succeeded',
  amountMinor: 600_000n,
  currency: 'NGN',
  feeMinor: 9_000n,
  method: 'NGN_CARD',
  chargeReference: 'ch_1',
  ...extra,
});

test('confirming a You collect gift', async (t) => {
  const database = await useDatabase(t);
  const { db } = database;
  const q = (text, values) =>
    database.pool.query(text, values).then((result) => result.rows);

  /** A verified Free organisation on the given route, and one ₦6,000 gift started on it. */
  const setUp = async ({ route = 'collect' } = {}) => {
    await database.fresh();
    const ownerId = await seedUser(database.pool);
    await q(
      `UPDATE users SET email = 'owner.example@example.com', email_verified_at = now() WHERE id = $1`,
      [ownerId],
    );
    const org = await seedOrganisation(database.pool, {
      ownerId,
      route,
      plan: 'free',
    });
    // The direct stand-in collection is named 'fake': a ready account at that provider too.
    await seedOrganisationAccount(database.pool, org.organisationId, {
      provider: 'fake',
    });
    // A You collect organisation takes gifts only with a checked bank.
    if (route === 'collect')
      await seedOrganisationBank(database.pool, org.organisationId);
    const [{ slug }] = await q(
      `SELECT slug FROM giving_organisations WHERE id = $1`,
      [org.organisationId],
    );
    const started = await startGift(
      db,
      { direct: fakeCollection('fake'), collect: fakeCollection() },
      sealing,
      {
        organisation: slug,
        category: 'offering',
        amountMinor: '600000',
        totalMinor: '600000',
        shareContact: false,
        source: 'link',
        idempotencyKey: randomUUID(),
        email: EMAIL,
        collectOn: true,
        urls: { webOrigin: WEB },
        receiptTokenOf: tokenOf,
      },
    );
    const [row] = await q(`SELECT * FROM giving_gifts WHERE id = $1`, [
      started.giftId,
    ]);
    return { org, slug, row };
  };

  const confirm = (giftId, verified, extra = {}) =>
    confirmGift(db, { giftId, verified, sealing, now: new Date(), ...extra });
  const giftOf = async (id) =>
    (await q(`SELECT * FROM giving_gifts WHERE id = $1`, [id]))[0];
  const transactions = () =>
    q(
      `SELECT id, operation_type, operation_key, gift_id FROM ledger_transactions`,
    );
  const mail = (type) =>
    q(`SELECT dedupe_key FROM mail_messages WHERE type = $1`, [type]);

  await t.test(
    'a succeeded read-back makes the gift successful, books it, and queues the receipt and first-gift email',
    async () => {
      const { org, slug, row } = await setUp();
      // The price snapshot the gift started with: Free, 3% of ₦6,000.
      assert.equal(row.route, 'collect');
      assert.equal(row.fee_minor, '18000');
      assert.equal(row.organisation_minor, '582000');
      const now = new Date();
      const result = await confirm(row.id, paid(), { now });
      assert.deepEqual(result, {
        outcome: 'successful',
        organisationSlug: slug,
      });
      const after = await giftOf(row.id);
      assert.equal(after.status, 'successful');
      assert.equal(after.method, 'card');
      assert.equal(after.charge_reference, 'ch_1');
      assert.equal(after.last_read_at.getTime(), now.getTime());
      const [transaction, ...others] = await transactions();
      assert.equal(others.length, 0);
      assert.equal(transaction.operation_type, 'gift_payment');
      assert.equal(transaction.operation_key, `gift_payment.${row.id}`);
      assert.equal(transaction.gift_id, row.id);
      const ORG = org.organisationId;
      assert.deepEqual(
        await q(
          `SELECT a.code, e.side, e.amount_minor::text AS amount, e.organisation_id
             FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
            WHERE e.transaction_id = $1
            ORDER BY a.code, e.side`,
          [transaction.id],
        ),
        [
          line('held_for_recipients', 'debit', '582000', ORG),
          line('organisation_payable', 'credit', '582000', ORG),
          line('platform_clearing', 'debit', '9000'),
          line('platform_fee_revenue', 'credit', '18000'),
          line('provider_fee_expense', 'debit', '9000'),
        ],
      );
      assert.equal(await organisationHeld(db, ORG), 582_000n);
      assert.deepEqual(await mail('gift_receipt'), [
        { dedupe_key: `gift_receipt:${row.id}` },
      ]);
      assert.deepEqual(await mail('giving_first_gift'), [
        { dedupe_key: `giving_first_gift:${ORG}` },
      ]);
    },
  );

  await t.test(
    'two confirmations at once book one gift_payment and queue one receipt',
    async () => {
      const { row } = await setUp();
      const outcomes = await Promise.all([
        confirm(row.id, paid()),
        confirm(row.id, paid()),
      ]);
      assert.deepEqual(outcomes.map((o) => o.outcome).sort(), [
        'already',
        'successful',
      ]);
      assert.equal((await transactions()).length, 1);
      assert.equal((await mail('gift_receipt')).length, 1);
    },
  );

  await t.test(
    'a read-back that took the money without a final fee keeps the gift pending past the grace',
    async () => {
      const { row } = await setUp();
      const now = new Date(
        row.created_at.getTime() + 30 * MIN + 2 * MIN + 1 * MIN,
      );
      const result = await confirm(
        row.id,
        {
          status: 'pending',
          collected: true,
          amountMinor: 600_000n,
          currency: 'NGN',
          feeMinor: 0n,
        },
        { now, pendingGraceMs: 2 * MIN },
      );
      assert.equal(result.outcome, 'still_pending');
      assert.equal((await giftOf(row.id)).status, 'pending');
      assert.equal((await transactions()).length, 0);
    },
  );

  await t.test(
    'a gift paid after giving_collect went off or the organisation was suspended is still booked',
    async () => {
      const { org, row } = await setUp();
      await q(
        `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
         VALUES ('giving_collect', false, 'staff', now(), 'Set by a test')
         ON CONFLICT (key) DO UPDATE SET enabled = false`,
      );
      await q(
        `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Set by a test'
          WHERE id = $1`,
        [org.organisationId],
      );
      assert.equal((await confirm(row.id, paid())).outcome, 'successful');
      assert.equal((await transactions()).length, 1);
    },
  );

  await t.test(
    'a gift started before the bank went to review is still booked',
    async () => {
      const { org, row } = await setUp();
      await q(
        `UPDATE payout_destinations SET name_check = 'review' WHERE organisation_id = $1`,
        [org.organisationId],
      );
      assert.equal((await confirm(row.id, paid())).outcome, 'successful');
      assert.equal((await transactions()).length, 1);
    },
  );

  await t.test(
    'a partner fee outside 0..amount books nothing and opens a staff issue',
    async () => {
      const { org, row } = await setUp();
      for (const feeMinor of [600_001n, -1n]) {
        const result = await confirm(row.id, paid({ feeMinor }));
        assert.equal(result.outcome, 'still_pending', String(feeMinor));
      }
      assert.equal((await giftOf(row.id)).status, 'pending');
      assert.equal((await transactions()).length, 0);
      assert.equal((await mail('gift_receipt')).length, 0);
      const issues = await q(
        `SELECT kind, dedupe_key, subject FROM issues WHERE dedupe_key = $1`,
        [`giving.gift_fee.${row.id}`],
      );
      assert.equal(issues.length, 1);
      assert.equal(issues[0].kind, 'payment_mismatch');
      assert.deepEqual(issues[0].subject, {
        organisationId: org.organisationId,
        giftId: row.id,
      });
      // A fee of the whole amount is still within it.
      assert.equal(
        (await confirm(row.id, paid({ feeMinor: 600_000n }))).outcome,
        'successful',
      );
    },
  );

  await t.test('a late payment after not_paid is booked once', async () => {
    const { row } = await setUp();
    const later = new Date(row.created_at.getTime() + 31 * MIN);
    await confirm(
      row.id,
      { status: 'not_found', amountMinor: 0n, currency: 'XXX', feeMinor: 0n },
      { now: later },
    );
    const failed = await giftOf(row.id);
    assert.deepEqual([failed.status, failed.failure], ['failed', 'not_paid']);
    assert.equal((await confirm(row.id, paid())).outcome, 'successful');
    assert.equal((await confirm(row.id, paid())).outcome, 'already');
    assert.equal((await transactions()).length, 1);
    assert.equal((await giftOf(row.id)).charge_reference, 'ch_1');
  });

  await t.test(
    "an organisation whose route account isn't ready takes no new gift, and a paid gift is still booked",
    async () => {
      const { slug, row } = await setUp();
      const notReady = async () => false;
      const attempt = (idempotencyKey) =>
        startGift(
          db,
          { direct: fakeCollection('fake'), collect: fakeCollection() },
          sealing,
          {
            organisation: slug,
            category: 'offering',
            amountMinor: '600000',
            totalMinor: '600000',
            shareContact: false,
            source: 'link',
            idempotencyKey,
            collectOn: true,
            urls: { webOrigin: WEB },
            receiptTokenOf: tokenOf,
            accountCheck: notReady,
          },
        );
      // A new gift and a repeat start of the gift at checkout are both refused.
      for (const key of [randomUUID(), row.idempotency_key])
        await assert.rejects(attempt(key), (error) => {
          assert.equal(error.code, 'GIVING_NOT_TAKING_GIFTS');
          return true;
        });
      assert.equal((await q(`SELECT id FROM giving_gifts`)).length, 1);
      // The giver already at checkout pays: the confirm path takes no account check, so the gift is
      // still recorded and booked once.
      assert.equal(confirmGift.length, 2);
      const result = await confirm(row.id, paid(), {
        accountCheck: () => {
          throw new Error('confirm must never read readiness');
        },
      });
      assert.equal(result.outcome, 'successful');
      assert.equal((await giftOf(row.id)).status, 'successful');
      const booked = await transactions();
      assert.equal(booked.length, 1);
      assert.equal(booked[0].operation_type, 'gift_payment');
    },
  );

  await t.test(
    "a direct gift is recorded and booked to its organisation's payable",
    async () => {
      const { org, row } = await setUp({ route: 'direct' });
      assert.equal(row.route, 'direct');
      const result = await confirm(
        row.id,
        paid({ method: 'NGN_BANK_TRANSFER', chargeReference: undefined }),
      );
      assert.equal(result.outcome, 'successful');
      const after = await giftOf(row.id);
      assert.equal(after.status, 'successful');
      assert.equal(after.method, 'bank_transfer');
      assert.equal(after.charge_reference, null);
      const [transaction, ...others] = await transactions();
      assert.equal(others.length, 0);
      assert.equal(transaction.operation_key, `gift_payment.${row.id}`);
      // Held by the partner on the organisation's own account: nothing is held by TipMe for it.
      assert.equal(await organisationHeld(db, org.organisationId), 0n);
      assert.equal((await mail('gift_receipt')).length, 1);
    },
  );

  await t.test(
    'a direct gift whose partner fee reads back above the gift is not booked: the gift waits',
    async () => {
      const { row } = await setUp({ route: 'direct' });
      const result = await confirm(row.id, paid({ feeMinor: 600_001n }), {
        pendingGraceMs: 60_000,
      });
      assert.equal(result.outcome, 'still_pending');
      assert.equal((await giftOf(row.id)).status, 'pending');
      assert.equal((await transactions()).length, 0);
    },
  );

  await t.test(
    'an adopted reference is written only to a gift that has none',
    async () => {
      const { row } = await setUp();
      await q(
        `UPDATE giving_gifts SET provider_reference = NULL WHERE id = $1`,
        [row.id],
      );
      await confirm(row.id, paid(), { adoptReference: 'platform:chk_9' });
      assert.equal((await giftOf(row.id)).provider_reference, 'platform:chk_9');
      // A gift that already has its reference keeps it.
      await confirm(row.id, paid(), { adoptReference: 'platform:other' });
      assert.equal((await giftOf(row.id)).provider_reference, 'platform:chk_9');
      const second = await setUp();
      // A read-back of another checkout than the gift's own (its start's answer landed meanwhile)
      // proves nothing about this gift: it waits for its own checkout's read.
      const result = await confirm(second.row.id, paid(), {
        adoptReference: 'platform:other',
      });
      assert.equal(result.outcome, 'still_pending');
      const after = await giftOf(second.row.id);
      assert.equal(after.provider_reference, second.row.provider_reference);
      assert.equal(after.status, 'pending');
      assert.equal(after.charge_reference, null);
      assert.equal((await transactions()).length, 0);
      // Naming its own checkout is not a mismatch.
      assert.equal(
        (
          await confirm(second.row.id, paid(), {
            adoptReference: second.row.provider_reference,
          })
        ).outcome,
        'successful',
      );
    },
  );

  await t.test(
    'a gift on the partner is booked in the environment its payment was confirmed in, from the webhook or reconciliation',
    async () => {
      // A gift recorded as the partner's ('bachs', no environment of its own), for an organisation
      // with no receive-only account there: only the payment can say which environment it was in.
      const onPartner = async () => {
        const { org, row } = await setUp();
        await q(`UPDATE giving_gifts SET provider = 'bachs' WHERE id = $1`, [
          row.id,
        ]);
        return { org, row };
      };
      const shareEnvironment = async (giftId) =>
        (
          await q(
            `SELECT environment FROM collect_transfers WHERE gift_id = $1`,
            [giftId],
          )
        )[0]?.environment;
      // A payment event names its adapter's environment.
      const fromEvent = await onPartner();
      const result = await confirm(fromEvent.row.id, paid(), {
        environment: 'live',
      });
      assert.equal(result.outcome, 'successful');
      assert.equal(await shareEnvironment(fromEvent.row.id), 'live');
      // Reconciliation passes its collection's.
      const fromReconcile = await onPartner();
      const totals = await reconcileGifts(db, {
        collection: {
          ...fakeCollection('bachs'),
          environment: 'sandbox',
          verify: async () => paid(),
        },
        sealing,
        now: new Date(),
        minAgeMs: 0,
      });
      assert.deepEqual(totals, {
        checked: 1,
        successful: 1,
        failed: 0,
        errors: 0,
      });
      assert.equal(await shareEnvironment(fromReconcile.row.id), 'sandbox');
    },
  );
});

function line(code, side, amount, organisationId = null) {
  return { code, side, amount, organisation_id: organisationId };
}
