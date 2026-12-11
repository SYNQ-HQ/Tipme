import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BachsApiError,
  UncertainProviderOutcomeError,
  createBachsProvider,
} from '../dist/index.js';

// The partner's new Connect (https://docs.bachs.io/connect/migrate/overview.md): from 17 Dec 2026
// every platform is on it, and an old-format call is refused. TipMe sends the old format first and,
// only on the two documented refusals, the same request in the new format.

const ACCOUNT = 'acct_3Wq8ZfT1yHnJ5sVe';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const refused = (code) =>
  jsonResponse(
    {
      detail: 'This is no longer used.',
      error_code: code,
      doc_url: 'https://docs.bachs.io/connect/migrate/changes',
    },
    400,
  );

/** Answers each request in turn. fetch is always this fake: nothing reaches a real origin. */
function fake(...answers) {
  const calls = [];
  const notes = [];
  const provider = createBachsProvider({
    apiKey: 'sk_sandbox_test',
    environment: 'sandbox',
    webhookSecrets: ['current-secret-0123456789'],
    onNote: (message, fields) => notes.push({ message, fields }),
    fetchImpl: async (url, init) => {
      const call = {
        method: init.method,
        path: `${url.pathname}${url.search}`,
        headers: init.headers,
        body: init.body === undefined ? undefined : JSON.parse(init.body),
      };
      calls.push(call);
      const answer = answers[calls.length - 1];
      if (answer === undefined) throw new Error('unexpected extra call');
      return typeof answer === 'function' ? answer(call) : answer;
    },
  });
  return { provider, calls, notes };
}

const newConnectAccount = (capabilities, overrides = {}) =>
  jsonResponse(
    {
      id: ACCOUNT,
      is_active: true,
      capabilities,
      responsibilities: { fees: { collector: 'platform' } },
      requirements: { currently_due: [] },
      ...overrides,
    },
    201,
  );

const ACCOUNT_INPUT = {
  contactEmail: 'ada@example.com',
  country: 'NG',
  displayName: 'Ada',
  entityType: 'individual',
  idempotencyKey: 'tipme-account-ada-1',
};

test('a direct account refused in the old format is created in the new format', async () => {
  const { provider, calls, notes } = fake(
    refused('configuration_not_used'),
    newConnectAccount({
      ngn_card_payments: { status: 'active', requested: true },
      ngn_bank_transfer_payments: { status: 'pending', requested: true },
      payouts: { status: 'active', requested: true },
      platform_transfers: { status: 'active', requested: true },
    }),
  );

  const account = await provider.createRecipientAccount(ACCOUNT_INPUT);

  assert.equal(calls.length, 2);
  assert.ok(calls[0].body.configuration, 'the old format goes first');
  const sent = calls[1].body;
  assert.equal(sent.configuration, undefined);
  assert.deepEqual(sent.capabilities, {
    ngn_card_payments: { requested: true },
    ngn_bank_transfer_payments: { requested: true },
    payouts: { requested: true },
    platform_transfers: { requested: true },
  });
  // Everything else is unchanged in the new Connect.
  assert.deepEqual(sent.responsibilities, { fees: { collector: 'platform' } });
  assert.deepEqual(sent.dashboard_features, { refunds: false });
  assert.equal(sent.contact_email, 'ada@example.com');
  assert.equal(sent.entity_type, 'individual');
  // The same key: if an earlier, unanswered call did create the account, the partner replays it
  // (or reports a conflict) rather than create a second one.
  assert.equal(calls[1].headers['Idempotency-Key'], 'tipme-account-ada-1');
  // The new capability names are read.
  assert.equal(account.ngnCardCollectionStatus, 'active');
  assert.equal(account.bankTransferStatus, 'pending');
  assert.equal(account.accountReference, ACCOUNT);
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0].fields, { operation: 'create_account' });
});

test('the refusal code is matched whatever its case', async () => {
  const { provider, calls } = fake(
    refused('CAPABILITY_RENAMED'),
    newConnectAccount({ ngn_card_payments: { status: 'pending' } }),
  );
  await provider.createRecipientAccount(ACCOUNT_INPUT);
  assert.equal(calls.length, 2);
});

test('a receive-only business account falls back to payouts and platform transfers', async () => {
  const { provider, calls } = fake(
    refused('configuration_not_used'),
    newConnectAccount({ payouts: { status: 'pending' } }),
  );
  await provider.createReceiveOnlyAccount({
    contactEmail: 'shop@example.com',
    country: 'NG',
    displayName: 'Corner Shop',
    idempotencyKey: 'tipme-business-1',
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.configuration, undefined);
  assert.deepEqual(calls[1].body.capabilities, {
    payouts: { requested: true },
    platform_transfers: { requested: true },
  });
  assert.equal(calls[1].body.entity_type, 'company');
  assert.deepEqual(calls[1].body.dashboard_features, { refunds: false });
  assert.equal(calls[1].headers['Idempotency-Key'], 'tipme-business-1');
});

test('a You collect person account falls back, then is named as before', async () => {
  const created = [];
  const { provider, calls } = fake(
    refused('capability_renamed'),
    newConnectAccount({ payouts: { status: 'pending' } }),
    jsonResponse({ id: ACCOUNT, capabilities: {} }),
  );
  await provider.createReceiveOnlyPersonAccount({
    contactEmail: 'tobi@example.com',
    country: 'NG',
    legalName: { first: 'Tobi', last: 'Adeyemi' },
    idempotencyKey: 'tipme-person-1',
    onCreated: async (reference) => created.push(reference),
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1].body.capabilities, {
    payouts: { requested: true },
    platform_transfers: { requested: true },
  });
  assert.equal(calls[1].body.first_name, 'Tobi');
  assert.equal(calls[1].headers['Idempotency-Key'], 'tipme-person-1');
  assert.deepEqual(created, [ACCOUNT]);
  // Naming is unchanged in the new Connect: name and relationship, no ID fields.
  assert.equal(calls[2].headers['Idempotency-Key'], 'tipme-person-1.name');
  assert.deepEqual(calls[2].body.fields.persons[0].relationship, {
    representative: true,
  });
});

test('any other refusal is not retried', async () => {
  const { provider, calls, notes } = fake(refused('VALIDATION_ERROR'));
  await assert.rejects(
    provider.createRecipientAccount(ACCOUNT_INPUT),
    (error) =>
      error instanceof BachsApiError &&
      error.providerCode === 'VALIDATION_ERROR',
  );
  assert.equal(calls.length, 1);
  assert.equal(notes.length, 0);
});

test('an unknown outcome is never retried in the other format', async () => {
  const { provider, calls } = fake(() => {
    throw new DOMException('timed out', 'TimeoutError');
  });
  await assert.rejects(
    provider.createRecipientAccount(ACCOUNT_INPUT),
    UncertainProviderOutcomeError,
  );
  assert.equal(calls.length, 1);
});

test('when the new format fails too, its error reaches the caller after two calls', async () => {
  const { provider, calls } = fake(
    refused('configuration_not_used'),
    refused('unknown_capability'),
  );
  await assert.rejects(
    provider.createRecipientAccount(ACCOUNT_INPUT),
    (error) =>
      error instanceof BachsApiError &&
      error.providerCode === 'unknown_capability',
  );
  assert.equal(calls.length, 2);
});

test('a key whose refusal the partner kept gets a fresh key for the new format', async () => {
  // The refusal is replayed for the new body: the key holds a refusal, so nothing was created
  // under it, and only then is a fresh key safe.
  const { provider, calls, notes } = fake(
    refused('configuration_not_used'),
    refused('configuration_not_used'),
    newConnectAccount({ ngn_card_payments: { status: 'pending' } }),
  );
  const account = await provider.createRecipientAccount(ACCOUNT_INPUT);
  assert.equal(account.accountReference, ACCOUNT);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].headers['Idempotency-Key'], 'tipme-account-ada-1');
  assert.equal(calls[2].headers['Idempotency-Key'], 'tipme-account-ada-1.c2');
  assert.equal(calls[2].body.configuration, undefined);
  assert.deepEqual(calls[1].body, calls[2].body);
  assert.equal(notes.length, 2);
});

test('a conflict on the same key is an unknown outcome, never a second account', async () => {
  const { provider, calls } = fake(
    refused('configuration_not_used'),
    jsonResponse({ error_code: 'idempotency_conflict' }, 409),
  );
  await assert.rejects(
    provider.createRecipientAccount(ACCOUNT_INPUT),
    UncertainProviderOutcomeError,
  );
  assert.equal(calls.length, 2);
});

test('fresh keys stay within 255 characters and distinct for long keys', async () => {
  const keys = ['a'.repeat(252) + 'xyz', 'a'.repeat(252) + 'xzz'];
  const sent = [];
  for (const key of keys) {
    const { provider, calls } = fake(
      refused('configuration_not_used'),
      refused('configuration_not_used'),
      newConnectAccount({}),
    );
    await provider.createRecipientAccount({
      ...ACCOUNT_INPUT,
      idempotencyKey: key,
    });
    const freshKey = calls[2].headers['Idempotency-Key'];
    assert.ok(freshKey.length <= 255);
    assert.match(freshKey, /^[\w.:-]+$/);
    sent.push(freshKey);
  }
  assert.notEqual(sent[0], sent[1]);
});

test('payout setup also gets a fresh key only after a kept refusal', async () => {
  const { provider, calls } = fake(
    refused('configuration_not_used'),
    refused('capability_renamed'),
    jsonResponse({ id: ACCOUNT, capabilities: {} }),
  );
  await provider.requestPayoutCapabilities(ACCOUNT);
  assert.equal(calls.length, 3);
  assert.equal(
    calls[2].headers['Idempotency-Key'],
    `payout-capabilities.${ACCOUNT}.c2`,
  );
});

test('payout setup falls back to the new capability names', async () => {
  const { provider, calls } = fake(
    refused('configuration_not_used'),
    jsonResponse({ id: ACCOUNT, capabilities: {} }),
  );
  await provider.requestPayoutCapabilities(ACCOUNT);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].path, `/v1/accounts/${ACCOUNT}`);
  assert.deepEqual(calls[1].body, {
    capabilities: {
      payouts: { requested: true },
      platform_transfers: { requested: true },
    },
  });
  assert.equal(
    calls[1].headers['Idempotency-Key'],
    `payout-capabilities.${ACCOUNT}`,
  );
});

test('the payout capability reads platform_transfers as transfers', async () => {
  const cases = [
    [{ payouts: 'active', platform_transfers: 'active' }, 'active'],
    [{ payouts: 'active', platform_transfers: 'restricted' }, 'restricted'],
    [{ payouts: 'active', platform_transfers: 'rejected' }, 'restricted'],
    [{ payouts: 'active' }, 'missing'],
  ];
  for (const [statuses, expected] of cases) {
    const capabilities = Object.fromEntries(
      Object.entries(statuses).map(([name, status]) => [name, { status }]),
    );
    const { provider } = fake(
      jsonResponse({
        id: ACCOUNT,
        capabilities,
        requirements: {
          currently_due: ['payout_destination', 'business_profile.url'],
          entries: [
            {
              field: 'payout_destination',
              status: 'currently_due',
              restricts_capabilities: ['platform_transfers'],
            },
            {
              field: 'business_profile.url',
              status: 'currently_due',
              restricts_capabilities: ['ngn_card_payments'],
            },
          ],
        },
      }),
    );
    assert.deepEqual(await provider.payoutCapability(ACCOUNT), {
      status: expected,
      requirementsDue: ['payout_destination'],
    });
  }
});

test('an account read understands the new names, and prefers them', async () => {
  const { provider } = fake(
    jsonResponse({
      id: ACCOUNT,
      is_active: true,
      capabilities: {
        ngn_card_payments: { status: 'active' },
        ngn_card_collection: { status: 'restricted' },
        ngn_bank_transfer_payments: { status: 'active' },
      },
      responsibilities: { fees: { collector: 'platform' } },
    }),
  );
  const account = await provider.getRecipientAccount(ACCOUNT);
  assert.equal(account.ngnCardCollectionStatus, 'active');
  assert.equal(account.bankTransferStatus, 'active');
});

test('a payout-only account gets a payout destination link when onboarding is refused', async () => {
  const { provider, calls, notes } = fake(
    refused('ONBOARDING_LINK_IS_FOR_SELLERS'),
    jsonResponse({ url: 'https://connect.bachs.io/payout/token' }, 201),
  );
  const url = await provider.createOnboardingLink({
    accountReference: ACCOUNT,
    refreshUrl: 'https://usetipme.xyz/onboarding/refresh',
    returnUrl: 'https://usetipme.xyz/onboarding/return',
  });
  assert.equal(url, 'https://connect.bachs.io/payout/token');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.type, 'onboarding');
  assert.deepEqual(calls[1].body, {
    type: 'payout_destination',
    refresh_url: 'https://usetipme.xyz/onboarding/refresh',
    return_url: 'https://usetipme.xyz/onboarding/return',
  });
  assert.deepEqual(notes[0].fields, { operation: 'account_link' });
  assert.match(notes[0].message, /payout destination link/);
});

test('an onboarding link refused for another reason is not retried', async () => {
  const { provider, calls } = fake(refused('configuration_not_used'));
  await assert.rejects(
    provider.createOnboardingLink({
      accountReference: ACCOUNT,
      refreshUrl: 'https://usetipme.xyz/onboarding/refresh',
      returnUrl: 'https://usetipme.xyz/onboarding/return',
    }),
    BachsApiError,
  );
  assert.equal(calls.length, 1);
});
