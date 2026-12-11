import assert from 'node:assert/strict';
import { test } from 'node:test';
import { refreshDirectAccount } from '../dist/giving/giving-direct-refresh.js';

// Giving phase 2, slice 2 (Task 4): reading an organisation's account back from the payment partner
// and making payouts TipMe-controlled. The port and the database functions are fakes; the account
// state it reads is the pretend partner's shape (made-up reference).

const ACCOUNT_ID = '0b0f6d1e-2f55-4f55-8f27-6a0f2f2d9c11';
const REFERENCE = 'mock_acct_00000000-0000-4000-8000-000000000001';
const NOW = new Date('2026-12-11T10:00:00Z');

const activeAccount = (extra = {}) => ({
  accountReference: REFERENCE,
  active: true,
  ngnCardCollectionStatus: 'active',
  bankTransferStatus: 'active',
  feeCollector: 'platform',
  requirementsDue: [],
  holdsLocalCurrency: true,
  ...extra,
});

function fakes({ account = activeAccount(), stamped = {}, manualFails } = {}) {
  const calls = [];
  const port = {
    name: 'mock',
    environment: 'sandbox',
    async createRecipientAccount() {
      throw new Error('not called');
    },
    async getRecipientAccount() {
      calls.push('get');
      return account;
    },
    async createOnboardingLink() {
      throw new Error('not called');
    },
    async holdLocalCurrency() {
      calls.push('hold');
      return { ...account, holdsLocalCurrency: true };
    },
    async payoutCapability() {
      calls.push('capability');
      return { status: 'active' };
    },
    async requestPayoutCapabilities() {
      calls.push('request-capabilities');
    },
    async setManualPayouts() {
      calls.push('manual');
      if (manualFails) throw manualFails;
    },
  };
  const recorded = [];
  const ops = {
    async setupOf() {
      return {
        capabilitiesRequested: false,
        manualPayouts: false,
        ...stamped,
      };
    },
    async markPayoutSetup(_db, input) {
      if (input.capabilitiesRequested) calls.push('stamp:capabilities');
      if (input.manualPayouts) calls.push('stamp:manual');
    },
    async record(_db, input) {
      calls.push('record');
      recorded.push(input);
      return {
        organisationId: 'org-1',
        becameReady: input.status === 'ACTIVE',
        status: input.status,
      };
    },
  };
  return { port, ops, calls, recorded };
}

const run = (parts, extra = {}) =>
  refreshDirectAccount({
    db: {},
    port: parts.port,
    ops: parts.ops,
    accountId: ACCOUNT_ID,
    reference: REFERENCE,
    now: NOW,
    ...extra,
  });

test('manual payouts are asked for before the account counts as set up', async () => {
  const parts = fakes();
  const answer = await run(parts);
  assert.ok(
    parts.calls.indexOf('manual') < parts.calls.indexOf('record'),
    parts.calls.join(' > '),
  );
  assert.ok(parts.calls.includes('stamp:manual'));
  assert.equal(parts.recorded[0].status, 'ACTIVE');
  assert.equal(answer.status, 'ACTIVE');
  assert.equal(answer.becameReady, true);
  assert.equal(answer.manualPayouts, true);
});

test('a failed manual-payouts call is logged by name and leaves it not ready', async () => {
  const failure = new TypeError('the partner said: secret detail 12345');
  const parts = fakes({ manualFails: failure });
  const logs = [];
  const answer = await run(parts, { log: (entry) => logs.push(entry) });
  assert.equal(answer.manualPayouts, false);
  // Never reported as set up: not stamped, and the owner is not told it is ready.
  assert.equal(parts.calls.includes('stamp:manual'), false);
  assert.notEqual(parts.recorded[0].status, 'ACTIVE');
  assert.equal(answer.becameReady, false);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].error, 'TypeError');
  assert.equal(JSON.stringify(logs).includes('secret detail'), false);
});

test('an account holding only USD is asked to hold naira', async () => {
  const parts = fakes({
    account: activeAccount({ holdsLocalCurrency: false }),
  });
  await run(parts);
  assert.ok(parts.calls.includes('hold'), parts.calls.join(' > '));
  assert.equal(parts.recorded[0].status, 'ACTIVE');
  // A failed hold is logged by name, and the account is not ready: a USD-only account never
  // confirms naira gifts, so it is recorded as onboarding (and the owner not told) until it holds naira.
  const failing = fakes({
    account: activeAccount({ holdsLocalCurrency: false }),
  });
  failing.port.holdLocalCurrency = async () => {
    throw new RangeError('no');
  };
  const logs = [];
  const answer = await run(failing, { log: (entry) => logs.push(entry) });
  assert.equal(logs[0].error, 'RangeError');
  assert.notEqual(failing.recorded[0].status, 'ACTIVE');
  assert.equal(failing.recorded[0].chargesEnabled, false);
  assert.equal(answer.becameReady, false);
});

test('steps the partner already answered are not asked again', async () => {
  const parts = fakes({
    stamped: { capabilitiesRequested: true, manualPayouts: true },
  });
  const answer = await run(parts);
  assert.equal(parts.calls.includes('manual'), false);
  assert.equal(parts.calls.includes('capability'), false);
  assert.equal(answer.manualPayouts, true);
});

test('missing payout capabilities are requested first', async () => {
  const parts = fakes();
  parts.port.payoutCapability = async () => ({ status: 'missing' });
  await run(parts);
  assert.ok(
    parts.calls.indexOf('request-capabilities') < parts.calls.indexOf('manual'),
  );
});
