import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEVELOPER_LIMIT_LABELS,
  DEVELOPER_LIMIT_NAMES,
  DEVELOPER_LIMITS_CHANGE,
  KEY_ALERT_KINDS,
  KEY_ALERT_OUTCOMES,
  KEY_LOOKUP_STARTS,
  OPS_CATALOGUE,
  SERIOUS_ACTIONS,
  SERIOUS_ACTION_PERMISSIONS,
  SERIOUS_ACTION_WORDS,
  formatApiKey,
  looksLikeWholeKey,
  opsDeveloperLimitsChangeSchema,
  opsDeveloperOverviewQuerySchema,
  opsKeyAlertHandledSchema,
  opsKeyAlertListQuerySchema,
  opsKeyLookupQuerySchema,
  opsKeyRevokeSchema,
} from '../dist/index.js';

// Public API step 10 (Ops → Developers, boards O1–O4): the lookup, staff revoke, overview, limits
// and leak-alert shapes, and the one new serious action.

const BODY = 'a'.repeat(43);
const KEY_ID = `key_${'Ab3'.repeat(8)}`;
const REASON = 'Two Free shops hit 60 a minute at lunch every day.';

test('lookup: a start and last four, or a key id, never both', () => {
  assert.deepEqual(KEY_LOOKUP_STARTS, [
    'tm_live_sk_',
    'tm_live_pk_',
    'tm_test_sk_',
    'tm_test_pk_',
  ]);
  const ok = (q) => opsKeyLookupQuerySchema.safeParse(q).success;
  assert.ok(ok({ start: 'tm_live_sk_', last4: 'x9Qa' }));
  assert.ok(ok({ keyId: KEY_ID }));
  assert.ok(!ok({ start: 'tm_live_sk_', last4: 'x9Q' }));
  assert.ok(!ok({ start: 'tm_live_sk_', last4: 'x9Q!' }));
  assert.ok(!ok({ start: 'tm_live_xx_', last4: 'x9Qa' }));
  assert.ok(!ok({ start: 'tm_live_sk_', last4: 'x9Qa', keyId: KEY_ID }));
  assert.ok(!ok({ keyId: 'key_short' }));
  assert.ok(!ok({}));
});

test('looksLikeWholeKey: a key or most of one, never a start or last four', () => {
  const key = formatApiKey('live', 'secret', BODY);
  assert.ok(looksLikeWholeKey(key));
  assert.ok(looksLikeWholeKey(`${key.slice(0, -1)}Z`), 'a broken checksum');
  assert.ok(looksLikeWholeKey(`  ${key.slice(0, 25)}  `));
  assert.ok(looksLikeWholeKey(`copied: tm_test_pk_${'b'.repeat(10)}`));
  assert.ok(!looksLikeWholeKey('tm_live_sk_'));
  assert.ok(!looksLikeWholeKey('x9Qa'));
  assert.ok(!looksLikeWholeKey(`tm_live_sk_${'c'.repeat(9)}`));
  assert.ok(!looksLikeWholeKey(KEY_ID));
});

test('staff revoke: a reason word and what happened, 1 to 500 characters', () => {
  const ok = (b) => opsKeyRevokeSchema.safeParse(b).success;
  assert.ok(ok({ reason: 'leaked', note: 'In a screenshot.' }));
  assert.ok(ok({ reason: 'abuse', note: 'x' }));
  assert.ok(ok({ reason: 'other', note: 'x'.repeat(500) }));
  assert.ok(!ok({ reason: 'other', note: '   ' }));
  assert.ok(!ok({ reason: 'other', note: 'x'.repeat(501) }));
  assert.ok(!ok({ reason: 'github', note: 'x' }));
  assert.ok(!ok({ reason: 'leaked' }));
  assert.ok(!ok({ reason: 'leaked', note: 'x', key: 'tm_live_sk_x' }));
});

test('overview: 24 hours or 7 days, live or test, live 24 hours by default', () => {
  assert.deepEqual(opsDeveloperOverviewQuerySchema.parse({}), {
    window: '24h',
    mode: 'live',
  });
  assert.ok(
    opsDeveloperOverviewQuerySchema.safeParse({ window: '7d', mode: 'test' })
      .success,
  );
  assert.ok(
    !opsDeveloperOverviewQuerySchema.safeParse({ window: '30d' }).success,
  );
});

test('limits change: one limit, 1 to 1,000,000 or null for the default, with a reason', () => {
  const ok = (b) =>
    opsDeveloperLimitsChangeSchema.safeParse({
      plan: 'free',
      name: 'requests_per_minute',
      value: 120,
      reason: REASON,
      ...b,
    }).success;
  assert.ok(ok({}));
  assert.ok(ok({ value: null }));
  assert.ok(ok({ value: 1 }));
  assert.ok(ok({ value: 1_000_000 }));
  assert.ok(ok({ confirmLargeChange: true }));
  assert.ok(!ok({ value: 0 }));
  assert.ok(!ok({ value: 1_000_001 }));
  assert.ok(!ok({ value: 1.5 }));
  assert.ok(!ok({ value: '120' }));
  assert.ok(!ok({ name: 'calls' }));
  assert.ok(!ok({ plan: 'business' }));
  assert.ok(!ok({ reason: 'short' }));
  assert.ok(!ok({ confirmLargeChange: false }));
});

test('every limit has the words the Limits page shows', () => {
  for (const name of DEVELOPER_LIMIT_NAMES)
    assert.equal(typeof DEVELOPER_LIMIT_LABELS[name], 'string', name);
  assert.equal(
    DEVELOPER_LIMIT_LABELS.requests_per_minute,
    'Calls a minute (live)',
  );
});

test('developer_limits.change is a serious action on developers.manage, which is sensitive', () => {
  assert.equal(DEVELOPER_LIMITS_CHANGE, 'developer_limits.change');
  assert.ok(SERIOUS_ACTIONS.includes('developer_limits.change'));
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['developer_limits.change'],
    'developers.manage',
  );
  assert.equal(
    SERIOUS_ACTION_WORDS['developer_limits.change'],
    'Change an API limit for a plan',
  );
  assert.equal(OPS_CATALOGUE['developers.manage'].sensitive, true);
});

test('alert kinds and outcomes; marking handled takes an optional note up to 500', () => {
  assert.deepEqual(KEY_ALERT_KINDS, ['github', 'browser']);
  assert.deepEqual(KEY_ALERT_OUTCOMES, [
    'revoked',
    'kept_test',
    'already_revoked',
    'refused_browser',
  ]);
  assert.ok(opsKeyAlertHandledSchema.safeParse({}).success);
  assert.ok(opsKeyAlertHandledSchema.safeParse({ note: 'Rolled.' }).success);
  assert.ok(
    !opsKeyAlertHandledSchema.safeParse({ note: 'x'.repeat(501) }).success,
  );
});

test('the alert cursor is a microsecond time and an id, as nextBefore gives it', () => {
  const ok = '2026-12-20T09:41:00.123456Z_0193e1d2-5a6b-7c8d-9e0f-112233445566';
  assert.equal(
    opsKeyAlertListQuerySchema.safeParse({ before: ok }).success,
    true,
  );
  for (const bad of ['2026-12-20T09:41:00Z', ok.replace('_', ' '), `${ok}x`])
    assert.equal(
      opsKeyAlertListQuerySchema.safeParse({ before: bad }).success,
      false,
      bad,
    );
});
