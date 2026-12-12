import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  mailForDomainEvent,
  mailSealing,
  recordPayoutOutcome,
  requestOrganisationWithdrawal,
  tellOrganisationWithdrawalOutcome,
} from '../../dist/index.js';
import { queuedMail } from '../../dist/test-support.js';
import {
  seedAdmin,
  seedGift,
  seedOrganisation,
  seedOrganisationBank,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Giving phase 2, slice 3b Task 13: the organisation hears when a withdrawal is paid or fails, in
// the app and by email, once per outcome. The pretend provider; nothing reaches a partner.

const sealing = mailSealing(Buffer.alloc(32, 7));
const NAIRA = 100n;
const OWED = 600_000n * NAIRA;
const FEE = 5_000n;
const [ADA] = DEMO_PROFILES;

const pretend = () => ({
  name: 'mock',
  capabilities: { connectedAccounts: false },
  payoutCapability: async () => ({ status: 'active', requirementsDue: [] }),
  payoutBalance: async () => ({ availableMinor: OWED }),
  quotePayoutFee: async () => ({ feeMinor: FEE, exact: false }),
  initiatePayout: async () => ({
    providerReference: `mock_out_${randomUUID()}`,
    status: 'pending',
  }),
  findPayoutByReference: async () => null,
  fetchPayoutStatus: async () => ({ status: 'not_found' }),
});

async function setUp(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const org = await seedOrganisation(database.pool, { route: 'collect' });
  const { organisationId } = org;
  await seedOrganisationBank(database.pool, organisationId, {});
  const { giftId } = await seedGift(database.pool, {
    organisationId,
    categoryId: org.categories.tithe,
    amountMinor: OWED,
  });
  await database.pool.query(
    `UPDATE giving_gifts SET route = 'direct', fee_bps = 0, fee_minor = 0, organisation_minor = $2 WHERE id = $1`,
    [giftId, String(OWED)],
  );
  const { bookGiftPayment } = await import('../../dist/index.js');
  await database.db.transaction((tx) =>
    bookGiftPayment(
      tx,
      {
        id: giftId,
        organisationId,
        route: 'direct',
        amountMinor: OWED,
        currency: 'NGN',
        feeMinor: 0n,
        organisationMinor: OWED,
      },
      0n,
    ),
  );
  // An allowed HQ admin, so the asker is not the owner. Both have verified addresses.
  const hq = await seedAdmin(database.pool, organisationId, 'hq_admin');
  await database.pool.query(
    `UPDATE giving_admins SET may_withdraw = true WHERE user_id = $1`,
    [hq],
  );
  await database.pool.query(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [org.ownerId, 'owner.grace@example.com'],
  );
  await database.pool.query(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [hq, 'admin.grace@example.com'],
  );
  return { database, db: database.db, org, organisationId, hq };
}

const withdraw = (db, input) =>
  requestOrganisationWithdrawal(db, {
    providers: { active: pretend(), withdrawOnly: [] },
    idempotencyKey: randomUUID(),
    ...input,
  });

const settle = (db, payoutId, outcome) =>
  recordPayoutOutcome(db, {
    payoutId,
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: `mock_out_${randomUUID()}`,
    outcome,
    signatureVerified: true,
    payload: {},
  });

const told = (database, kind) =>
  database.pool
    .query(
      `SELECT user_id, title, body, giving_organisation_id FROM notifications WHERE kind = $1 ORDER BY title`,
      [kind],
    )
    .then((r) => r.rows);

const mails = async (db, type) =>
  (await queuedMail(db, sealing, { limit: 100 })).filter(
    (m) => m.type === type,
  );

test('a paid withdrawal tells the owner and the admin who asked, once', async (t) => {
  const { database, db, org, organisationId, hq } = await setUp(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: hq,
    amountMinor: 100_000n * NAIRA,
  });
  await settle(db, payoutId, 'paid');
  await tellOrganisationWithdrawalOutcome(db, sealing, {
    payoutId,
    event: 'payout.paid',
  });
  const notices = await told(database, 'giving_withdrawal_paid');
  assert.equal(notices.length, 2);
  assert.deepEqual(
    notices.map((n) => n.user_id).sort(),
    [org.ownerId, hq].sort(),
  );
  for (const notice of notices) {
    assert.equal(notice.giving_organisation_id, organisationId);
    assert.equal(
      notice.title,
      '₦99,950 is on its way to your bank ending 6789',
    );
    assert.doesNotMatch(
      `${notice.title} ${notice.body}`,
      /bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i,
    );
  }
  const sent = await mails(db, 'giving_withdrawal_paid');
  assert.deepEqual(sent.map((m) => m.to).sort(), [
    'admin.grace@example.com',
    'owner.grace@example.com',
  ]);
  assert.equal(sent[0].data.amountMinor, String(100_000n * NAIRA - FEE));
  assert.equal(sent[0].data.last4, '6789');

  // Handling the event again, through the mailer too, adds nothing.
  await tellOrganisationWithdrawalOutcome(db, sealing, {
    payoutId,
    event: 'payout.paid',
  });
  await mailForDomainEvent(db, sealing, 'payout.paid', {
    payoutId,
    organisationId,
  });
  assert.equal((await told(database, 'giving_withdrawal_paid')).length, 2);
  assert.equal((await mails(db, 'giving_withdrawal_paid')).length, 2);
  // An organisation's payout is never mailed as a person's or a business's.
  assert.equal((await mails(db, 'withdrawal_paid')).length, 0);
});

test('a missing bank row never invents digits, and the mail names the organisation in its link', async (t) => {
  const { database, db, org, organisationId } = await setUp(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  await settle(db, payoutId, 'paid');
  await database.pool.query(
    `UPDATE payouts SET destination_id = NULL WHERE id = $1`,
    [payoutId],
  );
  await tellOrganisationWithdrawalOutcome(db, sealing, {
    payoutId,
    event: 'payout.paid',
  });
  const [notice] = await told(database, 'giving_withdrawal_paid');
  assert.equal(notice.title, '₦99,950 is on its way to your bank');
  const [sent] = await mails(db, 'giving_withdrawal_paid');
  assert.equal(sent.data.last4, undefined);
  assert.equal(sent.data.organisationId, organisationId);
});

test('an admin who asked and was since removed is not told; the owner still is', async (t) => {
  const { database, db, org, organisationId, hq } = await setUp(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: hq,
    amountMinor: 100_000n * NAIRA,
  });
  await database.pool.query(
    `UPDATE giving_admins SET removed_at = now() WHERE user_id = $1 AND organisation_id = $2`,
    [hq, organisationId],
  );
  await settle(db, payoutId, 'paid');
  await tellOrganisationWithdrawalOutcome(db, sealing, {
    payoutId,
    event: 'payout.paid',
  });
  const notices = await told(database, 'giving_withdrawal_paid');
  assert.deepEqual(
    notices.map((n) => n.user_id),
    [org.ownerId],
  );
  assert.deepEqual(
    (await mails(db, 'giving_withdrawal_paid')).map((m) => m.to),
    ['owner.grace@example.com'],
  );
});

test('the owner who asked is told once, not twice', async (t) => {
  const { database, db, org, organisationId } = await setUp(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  await settle(db, payoutId, 'failed');
  await mailForDomainEvent(db, sealing, 'payout.failed', {
    payoutId,
    organisationId,
  });
  const notices = await told(database, 'giving_withdrawal_failed');
  assert.equal(notices.length, 1);
  assert.equal(
    notices[0].title,
    `A withdrawal of ₦${(100_000n - 50n).toLocaleString('en')} didn’t go through`,
  );
  assert.equal((await mails(db, 'giving_withdrawal_failed')).length, 1);
});

test('a request in parts is told once both settle, paid and failed apart', async (t) => {
  const { database, db, org, organisationId } = await setUp(t);
  const { payoutId } = await withdraw(db, {
    organisationId,
    userId: org.ownerId,
    amountMinor: 100_000n * NAIRA,
  });
  // Make it a request in two parts: the same payout row copied as a second part of one group.
  const groupId = randomUUID();
  const columns = (
    await database.pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'payouts'`,
    )
  ).rows.map((row) => row.column_name);
  await database.pool.query(
    `UPDATE payouts SET withdrawal_group_id = $2, group_part = 1 WHERE id = $1`,
    [payoutId, groupId],
  );
  const secondId = randomUUID();
  const copy = columns.map((c) => `"${c}"`);
  const select = columns.map((c) =>
    c === 'id'
      ? '$2::uuid'
      : c === 'group_part'
        ? '2'
        : c === 'amount_minor'
          ? '15000000'
          : c === 'user_fee_minor'
            ? '0'
            : [
                  'idempotency_key',
                  'account_reference',
                  'provider_reference',
                ].includes(c)
              ? `${c} || '-2'`
              : `"${c}"`,
  );
  await database.pool.query(
    `INSERT INTO payouts (${copy.join(', ')}) SELECT ${select.join(', ')} FROM payouts WHERE id = $1`,
    [payoutId, secondId],
  );
  await settle(db, payoutId, 'paid');
  // Part 2 is still on its way: nothing yet.
  await mailForDomainEvent(db, sealing, 'payout.paid', { payoutId });
  assert.equal((await told(database, 'giving_withdrawal_paid')).length, 0);
  await settle(db, secondId, 'failed');
  await mailForDomainEvent(db, sealing, 'payout.failed', {
    payoutId: secondId,
  });
  // Each part's event asks again; nothing doubles.
  await mailForDomainEvent(db, sealing, 'payout.paid', { payoutId });
  const paid = await told(database, 'giving_withdrawal_paid');
  const failed = await told(database, 'giving_withdrawal_failed');
  assert.equal(paid.length, 1);
  assert.equal(failed.length, 1);
  assert.equal(paid[0].user_id, org.ownerId);
  assert.match(paid[0].title, /^₦99,950 is on its way/);
  assert.match(failed[0].title, /^A withdrawal of ₦150,000 /);
  assert.equal((await mails(db, 'giving_withdrawal_paid')).length, 1);
  assert.equal((await mails(db, 'giving_withdrawal_failed')).length, 1);
});

test('a person’s withdrawal mail is unchanged', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  await database.pool.query(
    `UPDATE users SET email = 'ada.okafor@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  const payoutId = '00000000-0000-7000-8000-00000000a001';
  await database.pool.query(
    `INSERT INTO payouts (id, profile_id, amount_minor, currency, status, idempotency_key, request_fingerprint)
     VALUES ($1, $2, 250000, 'NGN', 'PAID', $3, $3)`,
    [payoutId, ADA.id, randomUUID()],
  );
  for (let i = 0; i < 2; i += 1)
    await mailForDomainEvent(database.db, sealing, 'payout.paid', {
      payoutId,
      profileId: ADA.id,
    });
  const sent = await mails(database.db, 'withdrawal_paid');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].data, { amountMinor: '250000' });
  assert.equal((await mails(database.db, 'giving_withdrawal_paid')).length, 0);
  // A business's own withdrawal mail is held by business-payouts.test.mjs, run unchanged.
});
