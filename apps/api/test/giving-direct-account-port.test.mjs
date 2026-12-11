import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordedProviderName } from '@tipme/contracts';
import { directAccountPortFor } from '../dist/giving/giving-direct-account.service.js';

// Giving phase 2, slice 2 (Task 4): what an organisation's account is made on, per copy. The
// adapters are fakes: nothing here reaches the payment partner.

const adapter = (name, environment) => {
  const calls = [];
  const fake = { name, environment, calls };
  for (const method of [
    'createRecipientAccount',
    'getRecipientAccount',
    'createOnboardingLink',
    'holdLocalCurrency',
    'setManualPayouts',
    'payoutCapability',
    'requestPayoutCapabilities',
  ])
    fake[method] = async (...args) => {
      calls.push([method, ...args]);
      return { status: 'active' };
    };
  return fake;
};

test('the pretend provider and the sandbox adapter are wired; a live copy has none', async () => {
  const mock = adapter('mock', 'sandbox');
  const bachs = adapter('bachs-sandbox', 'sandbox');
  const pretend = directAccountPortFor('mock', { mock, bachs: null });
  assert.equal(pretend.name, 'mock');
  assert.equal(pretend.environment, 'sandbox');
  assert.equal(recordedProviderName(pretend.name), 'mock');

  const sandbox = directAccountPortFor('bachs-sandbox', { mock, bachs });
  assert.equal(sandbox.name, 'bachs-sandbox');
  assert.equal(sandbox.environment, 'sandbox');
  // Rows record 'bachs', never the sandbox name (R1).
  assert.equal(recordedProviderName(sandbox.name), 'bachs');
  await sandbox.setManualPayouts('acct_made_up');
  assert.deepEqual(bachs.calls, [['setManualPayouts', 'acct_made_up']]);
  assert.deepEqual(mock.calls, []);

  // A sandbox copy without its adapter, and a live copy, build nothing and never throw.
  assert.equal(
    directAccountPortFor('bachs-sandbox', { mock, bachs: null }),
    null,
  );
  assert.equal(
    directAccountPortFor('bachs-live', {
      mock,
      bachs: adapter('bachs-live', 'live'),
    }),
    null,
  );
});
