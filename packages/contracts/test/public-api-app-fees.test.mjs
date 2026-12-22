import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  APP_FEE_PROCESSING_PAYERS,
  APP_FEE_SERIOUS_ACTIONS,
  FEATURE_SWITCHES,
  FEATURE_SWITCH_CATALOGUE,
  PUBLIC_API_ERRORS,
  PUBLIC_API_ERROR_CODES,
  SERIOUS_ACTIONS,
  SERIOUS_ACTION_PERMISSIONS,
  SERIOUS_ACTION_WORDS,
  apiErrorCodes,
  appFeeRequestSchema,
  appFeeSettingSchema,
  appFeeWords,
  oauthAppInputSchema,
  oauthAppUpdateSchema,
  opsAppFeeCapChangeSchema,
  opsAppRateChangeSchema,
  percentToBps,
  publicApiCheckoutSchema,
  publicApiCreateCheckoutSchema,
} from '../dist/index.js';

// Public API step 9 (plan 2026-12-20-public-api-step9-app-fees, Task 1): app fees.

const REASON = 'Margin check done for app fees.';

test('a percent fee is whole basis points: 2.5% is 250, three decimals are refused', () => {
  assert.equal(percentToBps('2.5'), 250);
  assert.equal(percentToBps('5'), 500);
  assert.equal(percentToBps('0.01'), 1);
  assert.equal(percentToBps('100'), 10_000);
  for (const bad of [
    '2.555',
    '0',
    '0.00',
    '-1',
    '100.01',
    '',
    'abc',
    '1e2',
    ' 5',
  ])
    assert.equal(percentToBps(bad), null, bad);
  assert.deepEqual(appFeeSettingSchema.parse({ kind: 'percent', bps: 250 }), {
    kind: 'percent',
    bps: 250,
  });
  for (const bps of [0, 10_001, 2.5])
    assert.equal(
      appFeeSettingSchema.safeParse({ kind: 'percent', bps }).success,
      false,
      String(bps),
    );
});

test('a fixed fee is a positive amount in kobo; none has nothing else', () => {
  assert.ok(
    appFeeSettingSchema.safeParse({ kind: 'fixed', amount: '10000' }).success,
  );
  for (const amount of ['0', '00', '-100', '1.5', 100])
    assert.equal(
      appFeeSettingSchema.safeParse({ kind: 'fixed', amount }).success,
      false,
      String(amount),
    );
  assert.ok(appFeeSettingSchema.safeParse({ kind: 'none' }).success);
  assert.equal(
    appFeeSettingSchema.safeParse({ kind: 'none', bps: 100 }).success,
    false,
  );
});

test('a checkout may ask a percent or fixed fee, never "none"', () => {
  assert.ok(
    appFeeRequestSchema.safeParse({ kind: 'percent', bps: 300 }).success,
  );
  assert.ok(
    appFeeRequestSchema.safeParse({ kind: 'fixed', amount: '5000' }).success,
  );
  assert.equal(appFeeRequestSchema.safeParse({ kind: 'none' }).success, false);
});

test('checkout create takes app_fee and stays strict; the read carries the priced fee', () => {
  const base = { page: 'kemi', amount: '500000', currency: 'NGN' };
  assert.ok(
    publicApiCreateCheckoutSchema.safeParse({
      ...base,
      app_fee: { kind: 'percent', bps: 250 },
    }).success,
  );
  assert.equal(
    publicApiCreateCheckoutSchema.safeParse({ ...base, app_fees: {} }).success,
    false,
  );
  assert.equal(
    publicApiCreateCheckoutSchema.safeParse({
      ...base,
      app_fee: { kind: 'none' },
    }).success,
    false,
  );
  const read = {
    object: 'checkout',
    id: 'chk_' + 'a'.repeat(24),
    mode: 'live',
    status: 'paid',
    page: 'kemi',
    amount: '500000',
    currency: 'NGN',
    supporter_name: null,
    message: null,
    return_url: null,
    metadata: {},
    url: 'https://usetipme.xyz/checkout/chk_' + 'a'.repeat(24),
    expires_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    tip: null,
  };
  assert.ok(
    publicApiCheckoutSchema.safeParse({ ...read, app_fee: null }).success,
  );
  assert.ok(
    publicApiCheckoutSchema.safeParse({
      ...read,
      app_fee: { amount: '25000', currency: 'NGN' },
    }).success,
  );
});

test('an app’s settings take a fee; an edit may change only the fee', () => {
  const app = {
    name: 'Example Books',
    logoUploadId: null,
    kind: 'server',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris: ['https://books.example.com/callback'],
    returnUrls: [],
    scopes: ['checkouts:write'],
    webhookUrlTest: null,
    webhookUrlLive: null,
    description: '',
  };
  assert.ok(oauthAppInputSchema.safeParse(app).success);
  assert.ok(
    oauthAppInputSchema.safeParse({
      ...app,
      fee: { kind: 'percent', bps: 500 },
    }).success,
  );
  assert.ok(
    oauthAppUpdateSchema.safeParse({ fee: { kind: 'fixed', amount: '10000' } })
      .success,
  );
});

test('the money switch: developer_app_fees, off, no variable', () => {
  assert.ok(FEATURE_SWITCHES.includes('developer_app_fees'));
  const entry = FEATURE_SWITCH_CATALOGUE.developer_app_fees;
  assert.equal(entry.label, 'App fees (apps’ own fee on tips)');
  assert.equal(entry.money, true);
  assert.equal(entry.default, false);
  assert.equal(entry.env, null);
  assert.equal(entry.seed, undefined);
});

test('the cap, an app’s rate and the sandbox record are two-person actions needing fees.manage', () => {
  assert.deepEqual(
    [...APP_FEE_SERIOUS_ACTIONS],
    [
      'app_fee_cap.change',
      'developer_app_rate.change',
      'app_fee_sandbox.confirm',
    ],
  );
  for (const action of APP_FEE_SERIOUS_ACTIONS) {
    assert.ok(SERIOUS_ACTIONS.includes(action), action);
    assert.equal(SERIOUS_ACTION_PERMISSIONS[action], 'fees.manage', action);
  }
  assert.equal(
    SERIOUS_ACTION_WORDS['app_fee_cap.change'],
    'Set the app fee cap and who pays processing on it',
  );
  assert.equal(
    SERIOUS_ACTION_WORDS['developer_app_rate.change'],
    'Set a custom TipMe rate for an app',
  );
  assert.equal(
    SERIOUS_ACTION_WORDS['app_fee_sandbox.confirm'],
    'Record that the app fees sandbox test passed',
  );
});

test('the cap request: whole bps 1 to 10,000, a payer, a reason', () => {
  assert.deepEqual([...APP_FEE_PROCESSING_PAYERS], ['app', 'tipme']);
  assert.ok(
    opsAppFeeCapChangeSchema.safeParse({
      capBps: 1234,
      processingPayer: 'app',
      reason: REASON,
    }).success,
  );
  for (const capBps of [0, 10_001, 12.5, '1234'])
    assert.equal(
      opsAppFeeCapChangeSchema.safeParse({
        capBps,
        processingPayer: 'tipme',
        reason: REASON,
      }).success,
      false,
      String(capBps),
    );
  assert.equal(
    opsAppFeeCapChangeSchema.safeParse({
      capBps: 1234,
      processingPayer: 'supporter',
      reason: REASON,
    }).success,
    false,
  );
  assert.equal(
    opsAppFeeCapChangeSchema.safeParse({ capBps: 1234, processingPayer: 'app' })
      .success,
    false,
  );
});

test('an app’s custom rate: 200 to 1,000 bps or back to the plan, with the agreement', () => {
  const ok = (bps) =>
    opsAppRateChangeSchema.safeParse({
      bps,
      agreement: 'Signed 20 Dec 2026, ref EB-1',
      reason: REASON,
    }).success;
  assert.equal(ok(250), true);
  assert.equal(ok(200), true);
  assert.equal(ok(1000), true);
  assert.equal(ok(null), true);
  assert.equal(ok(199), false);
  assert.equal(ok(1001), false);
  assert.equal(
    opsAppRateChangeSchema.safeParse({
      bps: 250,
      agreement: '',
      reason: REASON,
    }).success,
    false,
  );
});

test('the refusals: two public (422), one internal', () => {
  for (const code of ['APP_FEE_UNAVAILABLE', 'APP_FEE_TOO_HIGH']) {
    assert.ok(PUBLIC_API_ERROR_CODES.includes(code), code);
    assert.equal(PUBLIC_API_ERRORS[code].status, 422, code);
  }
  for (const code of [
    'APP_FEE_UNAVAILABLE',
    'APP_FEE_TOO_HIGH',
    'APP_FEE_CAP_NOT_SET',
  ])
    assert.ok(apiErrorCodes.includes(code), code);
});

test('fee words: percent with up to two decimals, fixed in naira', () => {
  assert.equal(appFeeWords({ kind: 'percent', bps: 250 }), '2.5%');
  assert.equal(appFeeWords({ kind: 'percent', bps: 500 }), '5%');
  assert.equal(appFeeWords({ kind: 'percent', bps: 1234 }), '12.34%');
  assert.equal(appFeeWords({ kind: 'fixed', amount: '10000' }), '₦100');
  assert.equal(appFeeWords({ kind: 'fixed', amount: '1250050' }), '₦12,500.50');
  assert.equal(appFeeWords({ kind: 'none' }), 'No fee');
});
