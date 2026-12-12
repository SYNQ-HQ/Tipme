import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from './giving-settlement-sandbox.mjs';

// The settlement sandbox check is run by the owner, never by CI or an agent. These tests run only
// `--dry-run` and the refusals, with `fetch` stubbed to throw: nothing here touches the network.

const KEY = 'sk_sandbox_TESTONLY_k3y_n0t_real_9f8e7d';
const throwingFetch = () => {
  throw new Error('the network must not be touched');
};

async function run(argv, env = {}) {
  const out = [];
  const err = [];
  const code = await main({
    argv,
    env: { BACHS_SANDBOX_API_KEY: KEY, ...env },
    fetchImpl: throwingFetch,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('--dry-run sends nothing and names every key', async () => {
  const dry = await run(['--dry-run']);
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /tipme-org-acct-/);
  assert.match(dry.out, /tipme-gift-transfer-/);
  assert.match(dry.out, /tipme-withdrawal-/);
  assert.match(dry.out, /sent nothing/);
  for (const path of [
    'POST /v1/accounts',
    'POST /v1/payouts/destinations',
    'POST /v1/transfers',
    'POST /v1/payouts',
  ])
    assert.ok(dry.out.includes(path), `missing ${path}`);
  assert.ok(!dry.out.includes(KEY), 'the key is never printed');
});

test('--dry-run needs no key', async () => {
  const dry = await run(['--dry-run'], { BACHS_SANDBOX_API_KEY: undefined });
  assert.equal(dry.code, 0, dry.err);
});

test('it refuses to run without --sandbox or --dry-run', async () => {
  const refused = await run([]);
  assert.equal(refused.code, 2);
  assert.match(refused.err, /--sandbox/);
});

test('it refuses a production-looking environment and a live key', async () => {
  for (const env of [
    { NODE_ENV: 'production' },
    { PAYMENT_PROVIDER: 'bachs-live' },
    { PAYMENTS_LIVE_ENABLED: 'true' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { BACHS_SANDBOX_API_KEY: ['sk', 'live', 'abcdefgh12345678'].join('_') },
  ]) {
    const refused = await run(['--sandbox'], env);
    assert.equal(refused.code, 2, JSON.stringify(Object.keys(env)));
    assert.ok(!refused.err.includes(KEY));
  }
});

test('the real run needs a test bank account, and never prints it', async () => {
  const missing = await run(['--sandbox'], {
    GIVING_CHECK_CONTACT_EMAIL: 'owner@example.com',
  });
  assert.equal(missing.code, 2);
  assert.match(missing.err, /GIVING_CHECK_BANK_CODE/);
});

test('the real run makes the four calls once each, with its keys, on a stub', async () => {
  const calls = [];
  const out = [];
  const stub = {
    createReceiveOnlyAccount: async (i) => {
      calls.push(['account', i.idempotencyKey]);
      return { accountReference: 'acct_STUB' };
    },
    holdLocalCurrency: async () => ({}),
    setManualPayouts: async () => {},
    payoutCapability: async () => ({ status: 'active' }),
    resolveBankAccount: async () => ({ accountName: 'GRACE ASSEMBLY' }),
    addPayoutDestination: async () => ({
      destinationRef: 'dest_STUB',
      status: 'usable',
    }),
    sendCollectTransfer: async (i) => {
      calls.push(['transfer', i.idempotencyKey]);
      return { transferRef: 'tr_STUB', status: 'pending' };
    },
    initiatePayout: async (i) => {
      calls.push(['payout', i.idempotencyKey]);
      return { providerReference: 'acct_STUB:po_STUB', status: 'pending' };
    },
  };
  const code = await main({
    argv: ['--sandbox'],
    env: {
      BACHS_SANDBOX_API_KEY: KEY,
      GIVING_CHECK_CONTACT_EMAIL: 'owner@example.com',
      GIVING_CHECK_BANK_CODE: '058',
      GIVING_CHECK_ACCOUNT_NUMBER: '0123456789',
    },
    fetchImpl: throwingFetch,
    loadPayments: async () => ({
      SANDBOX_API_ORIGIN: 'https://sandbox-api.bachs.io',
      createBachsProvider: () => stub,
    }),
    stdout: (line) => out.push(line),
    stderr: (line) => out.push(line),
  });
  assert.equal(code, 0, out.join('\n'));
  assert.deepEqual(
    calls.map(([what]) => what),
    ['account', 'transfer', 'transfer', 'payout'],
  );
  assert.match(calls[0][1], /^tipme-org-acct-/);
  assert.equal(calls[1][1], calls[2][1]);
  assert.match(calls[1][1], /^tipme-gift-transfer-/);
  assert.match(calls[3][1], /^tipme-withdrawal-/);
  assert.ok(!out.join('\n').includes(KEY));
  assert.ok(!out.join('\n').includes('0123456789'));
});
