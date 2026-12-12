import assert from 'node:assert/strict';
import { test } from 'node:test';
import { organisationMerchantReadiness } from '../dist/index.js';

// Giving slice 2, Task 1: one readiness rule for an organisation's merchant account, whichever
// provider holds it. Ready needs an active account, card and bank transfer active, fees on TipMe.
const account = (over = {}) => ({
  accountReference: 'acct_test',
  active: true,
  ngnCardCollectionStatus: 'active',
  bankTransferStatus: 'active',
  feeCollector: 'platform',
  requirementsDue: [],
  holdsLocalCurrency: true,
  ...over,
});

const table = [
  ['active with card and bank transfer', {}, 'ACTIVE', true],
  [
    'bank transfer still pending',
    { bankTransferStatus: 'pending' },
    'ONBOARDING',
    false,
  ],
  [
    'bank transfer rejected',
    { bankTransferStatus: 'rejected' },
    'RESTRICTED',
    false,
  ],
  [
    'bank transfer restricted',
    { bankTransferStatus: 'restricted' },
    'RESTRICTED',
    false,
  ],
  [
    'fees fall on the organisation',
    { feeCollector: 'connected_account' },
    'RESTRICTED',
    false,
  ],
  [
    'a new account',
    {
      active: false,
      ngnCardCollectionStatus: 'pending',
      bankTransferStatus: 'pending',
      requirementsDue: ['company.verification'],
    },
    'ONBOARDING',
    false,
  ],
];

for (const [name, over, status, chargesEnabled] of table)
  test(`organisationMerchantReadiness: ${name}`, () => {
    assert.deepEqual(organisationMerchantReadiness(account(over)), {
      status,
      chargesEnabled,
    });
  });
