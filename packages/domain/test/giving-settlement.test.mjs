import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GIVING_FEE_BPS_MAX,
  GIVING_FEE_BPS_MIN,
  GIVING_LIMIT_DEFAULTS,
  ORGANISATION_NAME_FILLER,
  compareOrganisationBankName,
  givingFeeBpsProblem,
  givingLimitsProblem,
} from '../dist/index.js';

test('a Giving fee is allowed from 150 to 1000 bps', () => {
  assert.equal(GIVING_FEE_BPS_MIN, 150n);
  assert.equal(GIVING_FEE_BPS_MAX, 1000n);
  for (const bps of [150n, 300n, 1000n])
    assert.equal(givingFeeBpsProblem(bps), null, String(bps));
});

test('a Giving fee outside 150 to 1000 bps gets a reason', () => {
  for (const bps of [149n, 1001n, -1n, 0n])
    assert.equal(typeof givingFeeBpsProblem(bps), 'string', String(bps));
});

test('the Giving limit defaults are allowed', () => {
  assert.deepEqual(GIVING_LIMIT_DEFAULTS, {
    dailyLimitMinor: 200_000_000n,
    firstWithdrawalCapMinor: 50_000_000n,
    allowanceMinor: 20_000_000n,
    delayHours: 24,
  });
  assert.equal(givingLimitsProblem(GIVING_LIMIT_DEFAULTS), null);
});

test('Giving limits outside their bounds get a reason', () => {
  const bad = [
    { firstWithdrawalCapMinor: 300_000_000n },
    { dailyLimitMinor: 999_999n, firstWithdrawalCapMinor: 500_000n },
    { dailyLimitMinor: 5_000_000_001n },
    { firstWithdrawalCapMinor: 0n },
    { allowanceMinor: -1n },
    { allowanceMinor: 5_000_000_001n },
    { delayHours: 169 },
    { delayHours: -1 },
    { delayHours: 1.5 },
  ];
  for (const change of bad)
    assert.equal(
      typeof givingLimitsProblem({ ...GIVING_LIMIT_DEFAULTS, ...change }),
      'string',
      JSON.stringify(change, (_, v) => (typeof v === 'bigint' ? String(v) : v)),
    );
  for (const change of [
    { allowanceMinor: 0n },
    { delayHours: 0 },
    { delayHours: 168 },
    { dailyLimitMinor: 1_000_000n, firstWithdrawalCapMinor: 1_000_000n },
  ])
    assert.equal(
      givingLimitsProblem({ ...GIVING_LIMIT_DEFAULTS, ...change }),
      null,
    );
});

test('an organisation’s bank name is compared with its registered name', () => {
  const table = [
    ['Grace Assembly', 'GRACE ASSEMBLY', 'match'],
    ['The Incorporated Trustees of Grace Assembly', 'Grace Assembly', 'match'],
    ['Grace Assembly Ltd', 'Grace Assembly Lekki', 'partial'],
    ['Redeemed Christian Church of God', 'RCCG', 'partial'],
    ['Grace Assembly', 'Tobi Adeyemi', 'none'],
    ['Grace Assembly', 'Ltd', 'none'],
    ['', 'Grace Assembly', 'none'],
    ['Grace Assembly', '', 'none'],
  ];
  for (const [registered, bank, expected] of table)
    assert.equal(
      compareOrganisationBankName(registered, bank),
      expected,
      `${registered} / ${bank}`,
    );
});

test('the organisation name filler is the fixed list', () => {
  assert.deepEqual(
    [...ORGANISATION_NAME_FILLER],
    [
      'the',
      'of',
      'and',
      'ltd',
      'limited',
      'plc',
      'inc',
      'incorporated',
      'trustees',
      'registered',
      'rc',
      'gte',
      'llc',
      'co',
      'company',
      'nig',
      'nigeria',
    ],
  );
});
