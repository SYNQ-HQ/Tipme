import assert from 'node:assert/strict';
import { test } from 'node:test';
import { organisationPayoutRoutes } from '../../dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
} from './giving-fixtures.mjs';
import { useDatabase } from './helpers.mjs';

// Giving phase 2, slice 3b Task 10: an organisation's payout routes, in withdrawal order.

const provider = (name, connectedAccounts) => ({
  name,
  capabilities: { connectedAccounts },
});

test('an organisation pays out receive-only first, then merchant', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { organisationId } = await seedOrganisation(database.pool);
  // The merchant account is written first, so order comes from the rule, not from insertion.
  const merchant = await seedOrganisationAccount(
    database.pool,
    organisationId,
    {
      provider: 'bachs',
      reference: 'acct_merchant',
    },
  );
  const receiveOnly = await seedOrganisationAccount(
    database.pool,
    organisationId,
    { provider: 'bachs', receiveOnly: true, reference: 'acct_receive' },
  );
  await seedOrganisationBank(database.pool, organisationId, {
    provider: 'bachs',
    paymentAccountId: merchant,
    last4: '1111',
  });
  await seedOrganisationBank(database.pool, organisationId, {
    provider: 'bachs',
    paymentAccountId: receiveOnly,
    last4: '2222',
  });
  const routes = await organisationPayoutRoutes(database.db, {
    organisationId,
    provider: provider('bachs-sandbox', true),
  });
  assert.deepEqual(
    routes.map((route) => [route.accountReference, route.destination.last4]),
    [
      ['acct_receive', '2222'],
      ['acct_merchant', '1111'],
    ],
  );
  assert.equal(routes[0].accountless, false);
  assert.equal(routes[0].manualPayouts, true);
});

test('another organisation and another provider are not mixed in', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const one = await seedOrganisation(database.pool);
  const two = await seedOrganisation(database.pool);
  await seedOrganisationAccount(database.pool, two.organisationId, {
    provider: 'bachs',
  });
  assert.deepEqual(
    await organisationPayoutRoutes(database.db, {
      organisationId: one.organisationId,
      provider: provider('bachs-sandbox', true),
    }),
    [],
  );
});

test('the pretend provider has one accountless route', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { organisationId } = await seedOrganisation(database.pool);
  await seedOrganisationBank(database.pool, organisationId, {
    provider: 'mock',
    last4: '3333',
  });
  const routes = await organisationPayoutRoutes(database.db, {
    organisationId,
    provider: provider('mock', false),
  });
  assert.equal(routes.length, 1);
  assert.equal(routes[0].accountless, true);
  assert.equal(routes[0].accountReference, null);
  assert.equal(routes[0].destination.last4, '3333');
});
