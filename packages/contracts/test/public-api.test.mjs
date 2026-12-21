import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import {
  API_KEY_KINDS,
  API_KEY_MODES,
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_PLANS,
  FEATURE_SWITCH_CATALOGUE,
  PUBLIC_API_ERRORS,
  PUBLIC_API_ERROR_CODES,
  PUBLIC_API_SCOPES,
  PUBLISHABLE_SCOPES,
  PUBLIC_API_REQUESTS_PER_IP_PER_MINUTE,
  TEST_MODE_REQUESTS_PER_MINUTE,
  apiKeyChecksum,
  apiKeyPrefix,
  base62,
  crc32,
  formatApiKey,
  parseApiKey,
  publicErrorDocUrl,
} from '../dist/index.js';

// Public developer API, step 1 (spec 2026-12-16-public-api-design: Keys, Conventions, Limits).

const body = () => base62(randomBytes(32));

test('a key is its prefix, 43 base62 characters and a 6-character checksum', () => {
  for (const mode of API_KEY_MODES)
    for (const kind of API_KEY_KINDS) {
      const key = formatApiKey(mode, kind, body());
      const short = kind === 'secret' ? 'sk' : 'pk';
      assert.match(
        key,
        new RegExp(`^tm_${mode}_${short}_[0-9A-Za-z]{43}[0-9A-Za-z]{6}$`),
      );
      assert.equal(key.startsWith(apiKeyPrefix(mode, kind)), true);
      assert.deepEqual(parseApiKey(key), {
        mode,
        kind,
        last4: key.slice(-4),
      });
    }
});

test('base62 of 32 bytes is always 43 characters, zeros included', () => {
  assert.equal(base62(new Uint8Array(32)).length, 43);
  assert.equal(base62(new Uint8Array(32).fill(255)).length, 43);
  assert.equal(base62(new Uint8Array(32)), '0'.repeat(43));
});

test('the checksum is 6 base62 characters and changes with the key', () => {
  const a = apiKeyChecksum(`tm_live_sk_${'a'.repeat(43)}`);
  const b = apiKeyChecksum(`tm_live_sk_${'a'.repeat(42)}b`);
  assert.match(a, /^[0-9A-Za-z]{6}$/);
  assert.notEqual(a, b);
  // CRC-32 of "123456789" is 0xCBF43926 (the standard check value).
  assert.equal(crc32('123456789'), 0xcbf43926);
});

test('anything but an exact, checksummed key is refused without a lookup', () => {
  const key = formatApiKey('live', 'secret', body());
  const flipped = `${key.slice(0, 20)}${key[20] === 'a' ? 'b' : 'a'}${key.slice(21)}`;
  for (const bad of [
    '',
    'Bearer x',
    key.slice(0, -1),
    `${key}x`,
    flipped,
    key.replace('tm_live_sk_', 'tm_prod_sk_'),
    key.replace('tm_live_sk_', 'tm_live_xk_'),
    key.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')),
    ` ${key}`,
  ])
    assert.equal(parseApiKey(bad), null, JSON.stringify(bad));
});

test('scopes are the spec’s seven; publishable keys only read pages and make checkouts', () => {
  assert.deepEqual(
    [...PUBLIC_API_SCOPES],
    [
      'pages:read',
      'checkouts:write',
      'tips:read',
      'tips.messages:read',
      'balance:read',
      'payouts:read',
      'events:read',
    ],
  );
  assert.deepEqual([...PUBLISHABLE_SCOPES], ['pages:read', 'checkouts:write']);
});

test('every public error code has a status, a message and a docs link, and names no partner', () => {
  assert.ok(PUBLIC_API_ERROR_CODES.length >= 10);
  for (const code of PUBLIC_API_ERROR_CODES) {
    const { status, message } = PUBLIC_API_ERRORS[code];
    assert.ok(status >= 400 && status < 600, code);
    assert.ok(message.length > 10, code);
    assert.doesNotMatch(message, /bachs/i, code);
    assert.equal(
      publicErrorDocUrl(code),
      `https://docs.usetipme.xyz/errors#${code}`,
    );
  }
  assert.equal(PUBLIC_API_ERRORS.UNAUTHENTICATED.status, 401);
  assert.equal(PUBLIC_API_ERRORS.SECRET_KEY_IN_BROWSER.status, 403);
  assert.equal(PUBLIC_API_ERRORS.RATE_LIMITED.status, 429);
  assert.equal(PUBLIC_API_ERRORS.API_CLOSED.status, 503);
  // Step 3: a key paused for card testing.
  assert.equal(PUBLIC_API_ERRORS.KEY_PAUSED.status, 403);
  // Step 10 (fix round 1): a revoked or rolled-out key says so.
  assert.equal(PUBLIC_API_ERRORS.KEY_REVOKED.status, 401);
  assert.ok(PUBLIC_API_ERROR_CODES.includes('KEY_REVOKED'));
});

test('limits by plan are the spec’s defaults', () => {
  assert.deepEqual([...DEVELOPER_PLANS], ['free', 'pro', 'business_pro']);
  assert.deepEqual(DEVELOPER_LIMIT_DEFAULTS, {
    free: {
      requests_per_minute: 60,
      requests_per_day: 5_000,
      open_checkouts: 100,
      checkouts_per_hour: 60,
      failed_payments_per_hour: 10,
      live_secret_keys: 2,
      live_publishable_keys: 2,
      webhook_endpoints: 1,
      oauth_apps: 1,
    },
    pro: {
      requests_per_minute: 300,
      requests_per_day: 50_000,
      open_checkouts: 1_000,
      checkouts_per_hour: 600,
      failed_payments_per_hour: 25,
      live_secret_keys: 10,
      live_publishable_keys: 10,
      webhook_endpoints: 5,
      oauth_apps: 5,
    },
    business_pro: {
      requests_per_minute: 600,
      requests_per_day: 200_000,
      open_checkouts: 2_000,
      checkouts_per_hour: 1_200,
      failed_payments_per_hour: 50,
      live_secret_keys: 20,
      live_publishable_keys: 20,
      webhook_endpoints: 10,
      oauth_apps: 10,
    },
  });
  assert.equal(TEST_MODE_REQUESTS_PER_MINUTE, 60);
});

test('one address may make twice the highest plan’s minute, counted before any key lookup', () => {
  assert.equal(
    PUBLIC_API_REQUESTS_PER_IP_PER_MINUTE,
    2 * DEVELOPER_LIMIT_DEFAULTS.business_pro.requests_per_minute,
  );
});

test('developer_api is off by default and not a money switch', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.developer_api;
  assert.equal(entry.default, false);
  assert.equal(entry.money, false);
  assert.equal(entry.env, null);
});
