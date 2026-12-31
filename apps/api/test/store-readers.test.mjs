import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadApiConfig } from '../dist/config.js';
import { testPurchasesCountFor } from '../dist/pro/store-readers.js';

// Whose test purchases count (ADR-0019). A store's reviewer buys with a test account in the released
// app, so in production that is allowed for named pages only; anyone else's would be free Pro.
const reviewers = ['store_review'];
const production = {
  DEPLOYMENT_MODE: 'production',
  NODE_ENV: 'production',
  STORE_TEST_HANDLES: reviewers,
};

test('in production a test purchase counts for the named pages only', () => {
  assert.equal(testPurchasesCountFor(production, 'store_review'), true);
  assert.equal(testPurchasesCountFor(production, 'ada'), false);
  assert.equal(testPurchasesCountFor(production, null), false);
  assert.equal(
    testPurchasesCountFor({ ...production, STORE_TEST_HANDLES: [] }, 'ada'),
    false,
  );
});

test('on a test copy everyone’s counts', () => {
  assert.equal(
    testPurchasesCountFor(
      { ...production, DEPLOYMENT_MODE: 'preview', STORE_TEST_HANDLES: [] },
      'ada',
    ),
    true,
  );
});

test('the names are read as people write them', () => {
  const config = loadApiConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db',
    REDIS_URL: 'redis://127.0.0.1:6379',
    MOCK_PROVIDER_WEBHOOK_SECRET: 'x'.repeat(32),
    STATUS_TOKEN_SECRET: 's'.repeat(32),
    AUTH_CODE_SECRET: 'a'.repeat(32),
    WEB_REVALIDATE_SECRET: 'r'.repeat(32),
    OPS_TOTP_KEY: Buffer.alloc(32, 1).toString('base64'),
    MAIL_SEAL_KEY: Buffer.alloc(32, 2).toString('base64'),
    STORE_TEST_HANDLES: ' @Store_Review, second ,',
  });
  assert.deepEqual(config.STORE_TEST_HANDLES, ['store_review', 'second']);
});
