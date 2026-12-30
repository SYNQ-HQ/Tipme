import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  clearExpiredPaymentRecords,
  deleteAccount,
  deleteExpiredBankChecks,
  deleteNotesOfClosedAccounts,
  mailSealing,
} from '../../dist/index.js';
import { referralWorld } from './referral-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Deleting old data (owner, 27 Dec 2026): supporters' notes when the account closes, and records
// when their time is up. Both sit behind switches the callers read; these are the deletes.

const sealing = mailSealing(Buffer.alloc(32, 7));
const CLOSED = new Date('2027-03-10T10:00:00Z');

async function world(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const w = referralWorld(database);
  return {
    ...w,
    db: database.db,
    /** A page with its account, closed at `closedAt` unless null. */
    async page({ closedAt = null } = {}) {
      const userId = await w.user();
      const profileId = await w.profile(userId);
      if (closedAt)
        await w.raw(async (q) => {
          await q(`UPDATE users SET deleted_at = $2 WHERE id = $1`, [
            userId,
            closedAt,
          ]);
          await q(`UPDATE profiles SET page_state = 'deleted' WHERE id = $1`, [
            profileId,
          ]);
        });
      return { userId, profileId };
    },
    /** A finished tip with a note, a name and the partner's payment behind it. */
    async tipWithNote(profileId, completedAt = CLOSED) {
      const tipId = await w.tip({ profileId }, completedAt);
      await w.raw(async (q) => {
        await q(
          `UPDATE tips SET payer_display_label = 'Example Supporter' WHERE id = $1`,
          [tipId],
        );
        await q(
          `INSERT INTO tip_messages (tip_id, body, may_show) VALUES ($1, 'Thank you for today', true)`,
          [tipId],
        );
        await q(
          `INSERT INTO message_flags (tip_id, hidden_at) VALUES ($1, $2)`,
          [tipId, completedAt],
        );
        await q(
          `INSERT INTO payment_attempts (id, intent_id, attempt_number, provider, provider_reference, status, created_at)
           SELECT $1, intent_id, 1, 'mock', $2, 'VERIFIED_SUCCEEDED', $4 FROM tips WHERE id = $3`,
          [randomUUID(), `pay_${tipId}`, tipId, completedAt],
        );
      });
      return tipId;
    },
    /** A developer's key, which every checkout made for a page needs. */
    async key(userId) {
      const id = randomUUID();
      await w.query(
        `INSERT INTO api_keys (id, public_id, user_id, name, mode, kind, secret_hash, last4, scopes)
         VALUES ($1, $2, $3, 'Server', 'live', 'secret', $4, 'abcd', ARRAY['checkouts:write'])`,
        [id, `key_${id}`, userId, randomBytes(32)],
      );
      return id;
    },
    async notes() {
      return (await w.rows(`SELECT tip_id FROM tip_messages`)).map(
        (r) => r.tip_id,
      );
    },
    async bankRow(profileId) {
      const id = randomUUID();
      await w.query(
        `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
           bank_name, account_last4, status, account_hash, name_digest)
         VALUES ($1, $2, 'mock', $3, '044', 'Example Bank', '1234', 'usable', $4, 'digest')`,
        [id, profileId, `dst_${id}`, `hash_${id}`],
      );
      return id;
    },
    async payout(profileId, { status = 'PAID', at, destinationId = null }) {
      const id = randomUUID();
      await w.raw((q) =>
        q(
          `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider, provider_reference,
             fee_transfer_reference, account_reference, destination_id, idempotency_key, request_fingerprint,
             paid_at, created_at)
           VALUES ($1, $2, 'NGN', 450000, $3, 'mock', $4, $5, 'acct_example', $6, $4, 'fp', $7, $7)`,
          [id, profileId, status, `po_${id}`, `fee_${id}`, destinationId, at],
        ),
      );
      return id;
    },
  };
}

test('closing an account keeps the notes unless it is told to delete them, and never the tip', async (t) => {
  const w = await world(t);
  const kept = await w.page();
  const gone = await w.page();
  const other = await w.page();
  // Failed tips: money would refuse the closing, and a note is written before anyone pays.
  const note = async (profileId) => {
    const tipId = await w.tip({ profileId }, CLOSED, { status: 'FAILED' });
    await w.query(
      `INSERT INTO tip_messages (tip_id, body) VALUES ($1, 'Thank you for today')`,
      [tipId],
    );
    return tipId;
  };
  const keptTip = await note(kept.profileId);
  const goneTip = await note(gone.profileId);
  const otherTip = await note(other.profileId);

  await deleteAccount(w.db, { userId: kept.userId, sealing });
  await deleteAccount(w.db, {
    userId: gone.userId,
    sealing,
    deleteNotes: true,
  });

  assert.deepEqual((await w.notes()).sort(), [keptTip, otherTip].sort());
  const [tip] = await w.rows(
    `SELECT gross_minor, status FROM tips WHERE id = $1`,
    [goneTip],
  );
  assert.equal(tip.status, 'FAILED');
  assert.ok(Number(tip.gross_minor) > 0);
});

test('the daily run deletes the notes of accounts already closed, and leaves open accounts alone', async (t) => {
  const w = await world(t);
  const closed = await w.page({ closedAt: CLOSED });
  const open = await w.page();
  const closedTips = [];
  for (let i = 0; i < 5; i += 1)
    closedTips.push(await w.tipWithNote(closed.profileId));
  const openTip = await w.tipWithNote(open.profileId);

  assert.deepEqual(await deleteNotesOfClosedAccounts(w.db, { batchSize: 2 }), {
    notes: 5,
  });
  assert.deepEqual(await w.notes(), [openTip]);
  const flags = await w.rows(`SELECT tip_id FROM message_flags`);
  assert.deepEqual(flags, [{ tip_id: openTip }]);
  const [tips] = await w.rows(
    `SELECT count(*)::int AS n FROM tips WHERE id = ANY($1)`,
    [closedTips],
  );
  assert.equal(tips.n, 5);
  assert.deepEqual(await deleteNotesOfClosedAccounts(w.db), { notes: 0 });
});

test('a note is kept while its tip is disputed or staff are looking at it, then goes', async (t) => {
  const w = await world(t);
  const { profileId } = await w.page({ closedAt: CLOSED });
  const disputed = await w.tipWithNote(profileId);
  const reported = await w.tipWithNote(profileId);
  await w.dispute(disputed, { status: 'open', createdAt: CLOSED });
  await w.query(
    `INSERT INTO issues (id, dedupe_key, kind, severity, subject, summary, opened_at)
     VALUES ($1, $2, 'message_reported', 'info', $3, 'Reported', $4)`,
    [
      randomUUID(),
      `message_report.${reported}`,
      JSON.stringify({ tipId: reported, profileId }),
      CLOSED,
    ],
  );

  assert.deepEqual(await deleteNotesOfClosedAccounts(w.db), { notes: 0 });

  await w.raw(async (q) => {
    await q(
      `UPDATE disputes SET status = 'won', settled_at = $1, decided_at = $1`,
      [CLOSED],
    );
    await q(
      `UPDATE issues SET status = 'resolved', resolved_at = $1, resolved_by = 'system'`,
      [CLOSED],
    );
  });
  assert.deepEqual(await deleteNotesOfClosedAccounts(w.db), { notes: 2 });
});

test('the copy of a note on a developer’s checkout goes too', async (t) => {
  const w = await world(t);
  const closed = await w.page({ closedAt: CLOSED });
  const open = await w.page();
  for (const page of [closed, open])
    await w.query(
      `INSERT INTO api_checkouts (id, public_id, user_id, key_id, profile_id, amount_minor, currency, message, expires_at)
       VALUES ($1, $2, $3, $4, $5, 100000, 'NGN', 'Thank you for today', $6)`,
      [
        randomUUID(),
        randomUUID(),
        page.userId,
        await w.key(page.userId),
        page.profileId,
        CLOSED,
      ],
    );
  await deleteNotesOfClosedAccounts(w.db);
  assert.deepEqual(
    await w.rows(
      `SELECT profile_id FROM api_checkouts WHERE message IS NOT NULL`,
    ),
    [{ profile_id: open.profileId }],
  );
});

test('bank and identity checks go five years after closing; the withdrawal and its amount stay', async (t) => {
  const w = await world(t);
  const due = new Date('2032-03-10T10:00:00Z');
  const closed = await w.page({ closedAt: CLOSED });
  const later = await w.page({ closedAt: new Date(CLOSED.getTime() + 1000) });
  const open = await w.page();
  const banks = {};
  for (const [name, page] of Object.entries({ closed, later, open })) {
    banks[name] = await w.bankRow(page.profileId);
    await w.query(
      `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference, status)
       VALUES ($1, $2, 'mock', 'sandbox', $3, 'ONBOARDING')`,
      [randomUUID(), page.profileId, `acct_${name}`],
    );
  }
  const payout = await w.payout(closed.profileId, {
    at: CLOSED,
    destinationId: banks.closed,
  });

  assert.deepEqual(
    await deleteExpiredBankChecks(w.db, new Date(due.getTime() - 1)),
    { accounts: 0 },
  );
  assert.deepEqual(await deleteExpiredBankChecks(w.db, due), { accounts: 1 });

  const left = await w.rows(`SELECT id FROM payout_destinations`);
  assert.deepEqual(
    left.map((r) => r.id).sort(),
    [banks.later, banks.open].sort(),
  );
  const refs = await w.rows(
    `SELECT provider_account_reference AS ref FROM payment_accounts
      WHERE provider_account_reference IS NOT NULL ORDER BY 1`,
  );
  assert.deepEqual(refs, [{ ref: 'acct_later' }, { ref: 'acct_open' }]);
  const [row] = await w.rows(
    `SELECT amount_minor, destination_id, account_reference FROM payouts WHERE id = $1`,
    [payout],
  );
  assert.equal(row.amount_minor, '450000');
  assert.equal(row.destination_id, null);
  assert.equal(row.account_reference, null);
  assert.deepEqual(await deleteExpiredBankChecks(w.db, due), { accounts: 0 });
});

test('a closed account with a withdrawal still moving keeps its bank details', async (t) => {
  const w = await world(t);
  const { profileId } = await w.page({ closedAt: CLOSED });
  const bank = await w.bankRow(profileId);
  await w.payout(profileId, {
    status: 'PROCESSING',
    at: CLOSED,
    destinationId: bank,
  });
  assert.deepEqual(
    await deleteExpiredBankChecks(w.db, new Date('2040-01-01T00:00:00Z')),
    { accounts: 0 },
  );
  assert.equal((await w.rows(`SELECT id FROM payout_destinations`)).length, 1);
});

test('payment records past their tax time lose every name and reference; amounts and dates stay', async (t) => {
  const w = await world(t);
  const staff = await w.user();
  const { profileId, userId } = await w.page();
  const in2026 = new Date('2026-12-31T22:59:59Z');
  const in2027 = new Date('2026-12-31T23:00:00Z'); // 1 January in Lagos
  const old = await w.tipWithNote(profileId, in2026);
  const recent = await w.tipWithNote(profileId, in2027);
  await w.refund(old, { status: 'PAID', createdAt: in2026, by: staff });
  await w.raw((q) =>
    q(
      `UPDATE tip_refunds SET provider_refund_reference = 'rf_1', updated_at = $1`,
      [in2026],
    ),
  );
  const oldPayout = await w.payout(profileId, { at: in2026 });
  const recentPayout = await w.payout(profileId, { at: in2027 });
  const moving = await w.payout(profileId, {
    at: in2026,
    status: 'PROCESSING',
  });
  for (const [ref, at] of [
    ['old', in2026],
    ['recent', in2027],
  ])
    await w.query(
      `INSERT INTO provider_events (id, provider, provider_event_id, event_type, signature_verified,
         payload_hash, payload, received_at)
       VALUES ($1, 'mock', $2, 'payment', true, 'h', '{"payer":"example"}', $3)`,
      [randomUUID(), ref, at],
    );
  await w.query(
    `INSERT INTO api_checkouts (id, public_id, user_id, key_id, profile_id, amount_minor, currency, supporter_name,
       message, metadata, status, expires_at, created_at)
     VALUES ($1, 'co_old', $2, $5, $3, 100000, 'NGN', 'Example Supporter', 'Hello', '{"order":"7"}', 'expired', $4, $4)`,
    [randomUUID(), userId, profileId, in2026, await w.key(userId)],
  );

  const before = await clearExpiredPaymentRecords(
    w.db,
    new Date('2033-12-31T22:59:59Z'),
  );
  assert.ok(Object.values(before).every((n) => n === 0));

  const now = new Date('2033-12-31T23:00:00Z');
  const cleared = await clearExpiredPaymentRecords(w.db, now, { batchSize: 1 });
  assert.equal(cleared.tips, 1);
  assert.equal(cleared.payouts, 1);

  const label = async (id) =>
    (
      await w.rows(`SELECT payer_display_label AS l FROM tips WHERE id = $1`, [
        id,
      ])
    )[0].l;
  assert.equal(await label(old), null);
  assert.equal(await label(recent), 'Example Supporter');
  const [amount] = await w.rows(
    `SELECT gross_minor, status, completed_at FROM tips WHERE id = $1`,
    [old],
  );
  assert.ok(Number(amount.gross_minor) > 0);
  assert.deepEqual(amount.completed_at, in2026);
  // Its own rule: a note stays until the person who received it closes their account.
  assert.equal((await w.notes()).length, 2);
  assert.deepEqual(
    await w.rows(
      `SELECT provider_reference AS ref FROM payment_attempts WHERE provider_reference IS NOT NULL`,
    ),
    [{ ref: `pay_${recent}` }],
  );
  const [refund] = await w.rows(
    `SELECT provider_reference, provider_refund_reference, reason, amount_minor FROM tip_refunds`,
  );
  assert.deepEqual(refund, {
    provider_reference: 'deleted',
    provider_refund_reference: null,
    reason: 'deleted',
    amount_minor: '1000',
  });
  const payouts = Object.fromEntries(
    (
      await w.rows(
        `SELECT id, provider_reference, fee_transfer_reference, account_reference, amount_minor FROM payouts`,
      )
    ).map((r) => [r.id, r]),
  );
  assert.equal(payouts[oldPayout].provider_reference, null);
  assert.equal(payouts[oldPayout].fee_transfer_reference, null);
  assert.equal(payouts[oldPayout].account_reference, null);
  assert.equal(payouts[oldPayout].amount_minor, '450000');
  assert.ok(payouts[recentPayout].provider_reference);
  assert.ok(payouts[moving].provider_reference, 'not finished: untouched');
  assert.deepEqual(
    await w.rows(
      `SELECT provider_event_id AS id, payload FROM provider_events ORDER BY 1`,
    ),
    [
      { id: 'old', payload: {} },
      { id: 'recent', payload: { payer: 'example' } },
    ],
  );
  assert.deepEqual(
    await w.rows(`SELECT supporter_name, message, metadata FROM api_checkouts`),
    [{ supporter_name: null, message: null, metadata: {} }],
  );

  const again = await clearExpiredPaymentRecords(w.db, now);
  assert.ok(
    Object.values(again).every((n) => n === 0),
    JSON.stringify(again),
  );
});

test('a payment with an undecided dispute or an unfinished refund is left whole', async (t) => {
  const w = await world(t);
  const staff = await w.user();
  const { profileId } = await w.page();
  const at = new Date('2026-06-01T10:00:00Z');
  const disputed = await w.tipWithNote(profileId, at);
  const refunding = await w.tipWithNote(profileId, at);
  await w.dispute(disputed, { status: 'open', createdAt: at });
  await w.refund(refunding, { status: 'PROCESSING', createdAt: at, by: staff });
  const cleared = await clearExpiredPaymentRecords(
    w.db,
    new Date('2040-01-01T00:00:00Z'),
  );
  assert.ok(
    Object.values(cleared).every((n) => n === 0),
    JSON.stringify(cleared),
  );
});

test('a decided dispute, the transfers behind a tip and a Pro payment lose their references too', async (t) => {
  const w = await world(t);
  const { profileId } = await w.page();
  const at = new Date('2026-06-01T10:00:00Z');
  const tipId = await w.tipWithNote(profileId, at);
  await w.dispute(tipId, { status: 'lost', createdAt: at });
  await w.raw(async (q) => {
    await q(
      `UPDATE disputes SET reason = 'fraud', evidence_text = 'They were here', evidence_state = 'submitted',
         evidence_asked_at = $1, evidence_submitted_at = $1, decided_at = $1, settled_at = $1, updated_at = $1,
         evidence_files = '[{"fileRef":"f_1","contentType":"image/png","bytes":10}]'`,
      [at],
    );
    await q(
      `INSERT INTO collect_transfers (id, kind, tip_id, profile_id, account_reference, provider, environment,
         amount_minor, currency, status, idempotency_key, transfer_reference, charge_reference, sent_at, paid_at,
         created_at, updated_at)
       VALUES ($1, 'share', $2, $3, 'acct_example', 'mock', 'sandbox', 1000, 'NGN', 'paid', $4, 'tr_1', 'ch_1',
         $5, $5, $5, $5)`,
      [randomUUID(), tipId, profileId, `tipme-collect-${tipId}`, at],
    );
    await q(
      `INSERT INTO pro_purchases (id, profile_id, method, price_id, amount_minor, currency, status, provider,
         provider_reference, checkout_url, account_reference, charge_reference, idempotency_key, fingerprint,
         created_at, updated_at)
       SELECT $1, $2, 'card', id, 500000, 'NGN', 'PAID', 'mock', 'pp_1', 'https://example.com', 'acct_example',
         'ch_2', 'k', 'f', $3, $3 FROM pro_prices LIMIT 1`,
      [randomUUID(), profileId, at],
    );
    // Pro bought in the phone app (ADR-0019): one long over, one still running.
    for (const [reference, next] of [
      ['1001', null],
      ['1002', at],
    ]) {
      const id = randomUUID();
      await q(
        `INSERT INTO store_subscriptions (id, profile_id, store, reference, product_id, sandbox, state, renews,
           started_at, paid_until, covered_until, read_at, next_read_at, created_at)
         VALUES ($1, $2, 'apple', $3, 'month', false, $4, false, $5, $5, $5, $5, $6, $5)`,
        [id, profileId, reference, next ? 'ACTIVE' : 'ENDED', at, next],
      );
      await q(
        `INSERT INTO store_payments (id, subscription_id, store, reference, price_milli, currency, paid_until, created_at)
         VALUES ($1, $2, 'apple', $3, 4900000, 'NGN', $4, $4)`,
        [randomUUID(), id, reference, at],
      );
    }
  });
  await clearExpiredPaymentRecords(w.db, new Date('2034-01-01T00:00:00Z'));
  const [dispute] = await w.rows(
    `SELECT partner_dispute_id LIKE 'deleted:%' AS gone, reason, evidence_text, evidence_files, status, amount_minor FROM disputes`,
  );
  assert.deepEqual(dispute, {
    gone: true,
    reason: null,
    evidence_text: 'deleted',
    evidence_files: [],
    status: 'lost',
    amount_minor: '1000',
  });
  assert.deepEqual(
    await w.rows(
      `SELECT account_reference, transfer_reference, charge_reference, amount_minor FROM collect_transfers`,
    ),
    [
      {
        account_reference: 'deleted',
        transfer_reference: null,
        charge_reference: null,
        amount_minor: '1000',
      },
    ],
  );
  assert.deepEqual(
    await w.rows(
      `SELECT provider_reference, checkout_url, account_reference, charge_reference, amount_minor FROM pro_purchases`,
    ),
    [
      {
        provider_reference: null,
        checkout_url: null,
        account_reference: null,
        charge_reference: null,
        amount_minor: '500000',
      },
    ],
  );
  for (const table of ['store_subscriptions', 'store_payments'])
    assert.deepEqual(
      await w.rows(
        `SELECT reference LIKE 'deleted:%' AS gone, reference = '1002' AS kept FROM ${table} ORDER BY 1`,
      ),
      [
        { gone: false, kept: true },
        { gone: true, kept: false },
      ],
      table,
    );
  const again = await clearExpiredPaymentRecords(
    w.db,
    new Date('2034-01-01T00:00:00Z'),
  );
  assert.equal(again.purchases, 0);
});
