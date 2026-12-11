import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  claimOrganisationMerchantAccount,
  directAccountReady,
  directAccountStateOf,
  markOrganisationMerchantAccount,
  markOrganisationPayoutSetup,
  organisationPaymentAccounts,
  recordOrganisationMerchantAccount,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedUser,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving phase 2, slice 2 (Task 3): an organisation's merchant account and the direct
// readiness check.

const NOW = new Date('2026-12-11T10:00:00Z');
const ACTIVE = {
  status: 'ACTIVE',
  chargesEnabled: true,
  feeCollector: 'platform',
  requirementsDue: [],
};

async function setUp(t, options = {}) {
  const database = await useDatabase(t);
  await database.fresh();
  const ownerId = await seedUser(database.pool);
  const org = await seedOrganisation(database.pool, {
    ownerId,
    merchantAccount: false,
    ...options,
  });
  return { database, ownerId, org };
}

const claim = (db, org, extra = {}) =>
  claimOrganisationMerchantAccount(db, {
    organisationId: org.organisationId,
    provider: 'mock',
    environment: 'sandbox',
    now: NOW,
    ...extra,
  });

test('an organisation gets one merchant claim, and a failed one restarts', async (t) => {
  const { database, org } = await setUp(t);
  const first = await claim(database.db, org);
  const second = await claim(database.db, org);
  assert.equal(first.create, true);
  assert.equal(second.create, false);
  assert.equal(second.accountId, first.accountId);
  assert.equal(first.idempotencyKey, `tipme-org-acct-${first.accountId}`);
  assert.equal(await database.count('payment_accounts'), 1);
  await markOrganisationMerchantAccount(database.db, {
    accountId: first.accountId,
    outcome: 'FAILED',
    now: NOW,
  });
  const again = await claim(database.db, org);
  assert.equal(again.create, true);
  assert.equal(again.accountId, first.accountId);
  assert.equal(again.idempotencyKey, first.idempotencyKey);
});

test('an unknown creation is asked again under the same key', async (t) => {
  const { database, org } = await setUp(t);
  const first = await claim(database.db, org);
  await markOrganisationMerchantAccount(database.db, {
    accountId: first.accountId,
    outcome: 'UNKNOWN',
    now: NOW,
  });
  const again = await claim(database.db, org);
  assert.equal(again.create, true);
  assert.equal(again.idempotencyKey, first.idempotencyKey);
  // A fresh creation in flight isn't asked twice; an old one without a reference is.
  assert.equal((await claim(database.db, org)).create, false);
  const later = new Date(NOW.getTime() + 3 * 60_000);
  assert.equal((await claim(database.db, org, { now: later })).create, true);
});

test("an unverified or suspended organisation can't claim", async (t) => {
  const { database, ownerId } = await setUp(t);
  const pending = await seedOrganisation(database.pool, {
    ownerId,
    status: 'pending',
    slug: 'pending-one',
  });
  await assert.rejects(claim(database.db, pending), {
    code: 'GIVING_NOT_VERIFIED',
  });
  const suspended = await seedOrganisation(database.pool, {
    ownerId,
    status: 'verified',
    slug: 'suspended-one',
    merchantAccount: false,
  });
  await database.pool.query(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'test' WHERE id = $1`,
    [suspended.organisationId],
  );
  await assert.rejects(claim(database.db, suspended), {
    code: 'GIVING_ORGANISATION_SUSPENDED',
  });
  assert.equal(await database.count('payment_accounts'), 0);
});

test('a reference is never replaced', async (t) => {
  const { database, org } = await setUp(t);
  const { accountId } = await claim(database.db, org);
  await recordOrganisationMerchantAccount(database.db, {
    accountId,
    providerAccountReference: 'acct_a',
    ...ACTIVE,
    now: NOW,
  });
  await assert.rejects(
    recordOrganisationMerchantAccount(database.db, {
      accountId,
      providerAccountReference: 'acct_b',
      ...ACTIVE,
      now: NOW,
    }),
    { code: 'IDEMPOTENCY_CONFLICT' },
  );
});

test('the owner is told once when the account becomes ready', async (t) => {
  const { database, org, ownerId } = await setUp(t);
  const { accountId } = await claim(database.db, org);
  const record = (now) =>
    recordOrganisationMerchantAccount(database.db, {
      accountId,
      providerAccountReference: 'acct_a',
      ...ACTIVE,
      now,
    });
  const first = await record(NOW);
  const second = await record(new Date(NOW.getTime() + 60_000));
  assert.equal(first.becameReady, true);
  assert.equal(second.becameReady, false);
  assert.equal(first.organisationId, org.organisationId);
  const { rows } = await database.pool.query(
    `SELECT user_id, kind, giving_organisation_id, title FROM notifications WHERE kind = 'giving_direct_account_ready'`,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, ownerId);
  assert.equal(rows[0].giving_organisation_id, org.organisationId);
});

test('a newly restricted account tells the owner once a day', async (t) => {
  const { database, org } = await setUp(t);
  const { accountId } = await claim(database.db, org);
  const restrict = (now) =>
    recordOrganisationMerchantAccount(database.db, {
      accountId,
      providerAccountReference: 'acct_a',
      status: 'RESTRICTED',
      chargesEnabled: false,
      feeCollector: 'platform',
      requirementsDue: ['business_name'],
      now,
    });
  await restrict(NOW);
  await restrict(new Date(NOW.getTime() + 60_000));
  const { rows } = await database.pool.query(
    `SELECT id FROM notifications WHERE kind = 'giving_direct_account_action_needed'`,
  );
  assert.equal(rows.length, 1);
});

test('direct readiness needs an active account with TipMe-controlled payouts', async (t) => {
  const { database } = await setUp(t);
  const ready = (orgId, provider = 'mock') =>
    directAccountReady(database.db, { organisationId: orgId, provider });
  const fresh = (slug) =>
    seedOrganisation(database.pool, { slug, merchantAccount: false });
  const none = await fresh('ready-none');
  assert.equal(await ready(none.organisationId), false);
  const onboarding = await fresh('ready-onboarding');
  await seedOrganisationAccount(database.pool, onboarding.organisationId, {
    status: 'ONBOARDING',
  });
  assert.equal(await ready(onboarding.organisationId), false);
  const noManual = await fresh('ready-nomanual');
  await seedOrganisationAccount(database.pool, noManual.organisationId, {
    manualPayouts: false,
  });
  assert.equal(await ready(noManual.organisationId), false);
  const theirFees = await fresh('ready-fees');
  await seedOrganisationAccount(database.pool, theirFees.organisationId);
  await database.pool.query(
    `UPDATE payment_accounts SET fee_collector = 'connected_account' WHERE organisation_id = $1`,
    [theirFees.organisationId],
  );
  assert.equal(await ready(theirFees.organisationId), false);
  const good = await fresh('ready-good');
  await seedOrganisationAccount(database.pool, good.organisationId);
  assert.equal(await ready(good.organisationId), true);
  assert.equal(await ready(good.organisationId, 'bachs'), false);
  const other = await fresh('ready-bachs');
  await seedOrganisationAccount(database.pool, other.organisationId, {
    provider: 'bachs',
  });
  assert.equal(await ready(other.organisationId, 'mock'), false);
  assert.equal(await ready(other.organisationId, 'bachs'), true);
});

test('payout setup is stamped and the state words follow the row', async (t) => {
  const { database, org } = await setUp(t);
  const { accountId } = await claim(database.db, org);
  const read = async () =>
    (
      await organisationPaymentAccounts(database.db, {
        organisationId: org.organisationId,
        provider: 'mock',
      })
    ).merchant;
  assert.equal(directAccountStateOf(null), 'none');
  assert.equal(directAccountStateOf(await read()), 'setting_up');
  await recordOrganisationMerchantAccount(database.db, {
    accountId,
    providerAccountReference: 'acct_a',
    ...ACTIVE,
    now: NOW,
  });
  assert.equal(directAccountStateOf(await read()), 'setting_up');
  await markOrganisationPayoutSetup(database.db, {
    accountId,
    capabilitiesRequested: true,
    manualPayouts: true,
    now: NOW,
  });
  const row = await read();
  assert.equal(row.manualPayouts, true);
  assert.equal(directAccountStateOf(row), 'ready');
  assert.equal(
    directAccountStateOf({ ...row, status: 'RESTRICTED' }),
    'needs_action',
  );
  const { rows } = await database.pool.query(
    `SELECT payout_capabilities_requested_at FROM payment_accounts WHERE id = $1`,
    [accountId],
  );
  assert.ok(rows[0].payout_capabilities_requested_at);
});

test("a person's and a business's accounts are untouched", async (t) => {
  const { database, org } = await setUp(t);
  await database.pool.query(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, status, provider_account_reference, charges_enabled)
     VALUES (gen_random_uuid(), (SELECT id FROM profiles LIMIT 1), 'mock', 'sandbox', 'ACTIVE', 'acct_person', true)`,
  );
  const snapshot = async () =>
    (
      await database.pool.query(
        `SELECT * FROM payment_accounts WHERE organisation_id IS NULL ORDER BY id`,
      )
    ).rows;
  const before = JSON.stringify(await snapshot());
  const { accountId } = await claim(database.db, org);
  await recordOrganisationMerchantAccount(database.db, {
    accountId,
    providerAccountReference: 'acct_a',
    ...ACTIVE,
    now: NOW,
  });
  await markOrganisationMerchantAccount(database.db, {
    accountId,
    outcome: 'UNKNOWN',
    now: NOW,
  });
  assert.equal(JSON.stringify(await snapshot()), before);
});
