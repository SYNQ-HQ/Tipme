import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DEMO_PROFILES,
  findPaymentAccountByReference,
  organisationPaymentAccounts,
} from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// TipMe Giving phase 2 foundation (Task 3): an organisation's partner accounts have one reader, and
// the reference lookup names an organisation as a third kind of owner.

const [ADA] = DEMO_PROFILES;

test('organisation accounts', async (t) => {
  const database = await useDatabase(t);
  const { db, pool } = database;

  await t.test('an organisation with no accounts has neither', async () => {
    await database.fresh();
    const { organisationId } = await seedOrganisation(pool, {
      merchantAccount: false,
    });
    assert.deepEqual(
      await organisationPaymentAccounts(db, {
        organisationId,
        provider: 'mock',
      }),
      { merchant: null, receiveOnly: null },
    );
  });

  await t.test(
    "an organisation's merchant and receive-only accounts are read apart",
    async () => {
      await database.fresh();
      const { organisationId } = await seedOrganisation(pool, {
        merchantAccount: false,
      });
      await seedOrganisationAccount(pool, organisationId, {
        reference: 'acct_merchant1',
        manualPayouts: false,
      });
      await seedOrganisationAccount(pool, organisationId, {
        receiveOnly: true,
        reference: 'acct_receive1',
      });
      // Another provider's account is not this provider's.
      await seedOrganisationAccount(pool, organisationId, {
        provider: 'bachs',
        reference: 'acct_other1',
      });
      const accounts = await organisationPaymentAccounts(db, {
        organisationId,
        provider: 'mock',
      });
      assert.equal(
        accounts.merchant.providerAccountReference,
        'acct_merchant1',
      );
      assert.equal(accounts.merchant.status, 'ACTIVE');
      assert.equal(accounts.merchant.chargesEnabled, true);
      assert.equal(accounts.merchant.manualPayouts, false);
      assert.deepEqual(accounts.merchant.requirementsDue, []);
      assert.equal(
        accounts.receiveOnly.providerAccountReference,
        'acct_receive1',
      );
      assert.equal(accounts.receiveOnly.chargesEnabled, false);
      assert.equal(accounts.receiveOnly.manualPayouts, true);
    },
  );

  await t.test(
    'findPaymentAccountByReference names the organisation',
    async () => {
      await database.fresh();
      const { organisationId } = await seedOrganisation(pool, {
        merchantAccount: false,
      });
      await seedOrganisationAccount(pool, organisationId, {
        reference: 'acct_org1',
        environment: 'sandbox',
        provider: 'bachs',
      });
      const find = (providerAccountReference) =>
        findPaymentAccountByReference(db, {
          provider: 'bachs',
          environment: 'sandbox',
          providerAccountReference,
        });
      assert.deepEqual(await find('acct_org1'), {
        organisationId,
        profileId: null,
        businessId: null,
      });
      // A person's and a business's rows still return their own owner.
      await pool.query(
        `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference, status, charges_enabled)
         VALUES ($1, $2, 'bachs', 'sandbox', 'acct_person1', 'ACTIVE', true)`,
        [randomUUID(), ADA.id],
      );
      assert.deepEqual(await find('acct_person1'), {
        organisationId: null,
        profileId: ADA.id,
        businessId: null,
      });
      const businessId = randomUUID();
      await pool.query(
        `INSERT INTO businesses (id, slug, name, contact_name, contact_email, created_by)
         VALUES ($1, 'mama-put', 'Mama Put', 'Ada', 'ada@example.com', $2)`,
        [businessId, ADA.userId],
      );
      await pool.query(
        `INSERT INTO payment_accounts (id, business_id, provider, environment, provider_account_reference, status, receive_only, charges_enabled)
         VALUES ($1, $2, 'bachs', 'sandbox', 'acct_biz1', 'ACTIVE', true, true)`,
        [randomUUID(), businessId],
      );
      assert.deepEqual(await find('acct_biz1'), {
        organisationId: null,
        profileId: null,
        businessId,
      });
    },
  );

  await t.test(
    'a verified organisation is seeded with a ready mock merchant account, a pending one with none',
    async () => {
      await database.fresh();
      const read = async (organisationId) =>
        organisationPaymentAccounts(db, { organisationId, provider: 'mock' });
      const verified = await seedOrganisation(pool);
      const { merchant, receiveOnly } = await read(verified.organisationId);
      assert.equal(merchant.status, 'ACTIVE');
      assert.equal(merchant.chargesEnabled, true);
      assert.equal(merchant.payoutsEnabled, true);
      assert.equal(merchant.manualPayouts, true);
      assert.equal(receiveOnly, null);
      const pending = await seedOrganisation(pool, { status: 'pending' });
      assert.equal((await read(pending.organisationId)).merchant, null);
      const bare = await seedOrganisation(pool, { merchantAccount: false });
      assert.equal((await read(bare.organisationId)).merchant, null);
    },
  );
});
