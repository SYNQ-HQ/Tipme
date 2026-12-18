import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  API_KEY_ROLL_OVERLAP_MS,
  apiErrorCodes,
  apiKeyCreateSchema,
  apiKeyRollSchema,
  PUBLIC_API_LOGGED_ROUTES,
  requestLogQuerySchema,
  WEBHOOK_TEST_EVENT_TYPE,
} from '../dist/index.js';

// Public developer API step 6a: the developer dashboard's own routes.

const secret = {
  name: 'Shop server',
  mode: 'test',
  kind: 'secret',
  scopes: ['pages:read', 'tips:read'],
};

const fieldsOf = (result) =>
  result.success ? [] : result.error.issues.map((i) => i.path.join('.'));

test('a live key needs a six-digit emailed code; a test key takes none', () => {
  assert.equal(apiKeyCreateSchema.safeParse(secret).success, true);
  assert.deepEqual(
    fieldsOf(apiKeyCreateSchema.safeParse({ ...secret, mode: 'live' })),
    ['emailCode'],
  );
  assert.equal(
    apiKeyCreateSchema.safeParse({
      ...secret,
      mode: 'live',
      emailCode: '123456',
    }).success,
    true,
  );
  assert.deepEqual(
    fieldsOf(apiKeyCreateSchema.safeParse({ ...secret, emailCode: '123456' })),
    ['emailCode'],
  );
  assert.equal(
    apiKeyCreateSchema.safeParse({
      ...secret,
      mode: 'live',
      emailCode: '12345',
    }).success,
    false,
  );
});

test('publishable keys only read pages and start checkouts; only they list websites', () => {
  assert.deepEqual(
    fieldsOf(apiKeyCreateSchema.safeParse({ ...secret, kind: 'publishable' })),
    ['scopes'],
  );
  assert.equal(
    apiKeyCreateSchema.safeParse({
      ...secret,
      kind: 'publishable',
      scopes: ['pages:read', 'checkouts:write'],
      allowedOrigins: ['https://shop.example.com'],
    }).success,
    true,
  );
  assert.deepEqual(
    fieldsOf(
      apiKeyCreateSchema.safeParse({
        ...secret,
        allowedOrigins: ['https://shop.example.com'],
      }),
    ),
    ['allowedOrigins'],
  );
});

test('a name is 1 to 60 characters; unknown scopes and fields are refused', () => {
  assert.equal(
    apiKeyCreateSchema.safeParse({ ...secret, name: '  ' }).success,
    false,
  );
  assert.equal(
    apiKeyCreateSchema.safeParse({ ...secret, name: 'x'.repeat(61) }).success,
    false,
  );
  assert.equal(
    apiKeyCreateSchema.safeParse({ ...secret, scopes: ['tips:write'] }).success,
    false,
  );
  assert.equal(
    apiKeyCreateSchema.safeParse({ ...secret, editable: true }).success,
    false,
  );
});

test('a roll keeps the old key 24 hours unless it is stopped now', () => {
  assert.equal(API_KEY_ROLL_OVERLAP_MS, 24 * 3_600_000);
  assert.deepEqual(apiKeyRollSchema.parse({}), { old: 'keep_24h' });
  assert.equal(apiKeyRollSchema.parse({ old: 'stop_now' }).old, 'stop_now');
  assert.equal(apiKeyRollSchema.safeParse({ old: 'later' }).success, false);
});

test('request log query: defaults, filters and refusals', () => {
  assert.deepEqual(requestLogQuerySchema.parse({ mode: 'test' }), {
    mode: 'test',
    window: '7d',
    limit: 50,
  });
  const full = requestLogQuerySchema.parse({
    mode: 'live',
    key: `key_${'a'.repeat(24)}`,
    status: '4xx',
    route: '/v1/pages/:handle',
    window: 'today',
    requestId: `req_${'B'.repeat(24)}`,
    cursor: '1797580000000000_1234',
    limit: '100',
  });
  assert.equal(full.limit, 100);
  for (const bad of [
    { status: '3xx' },
    { route: '/v1/me/developer/keys' },
    { window: '90d' },
    { cursor: 'abc' },
    { cursor: '1234' },
    { limit: '101' },
    { key: 'key_short' },
  ])
    assert.equal(
      requestLogQuerySchema.safeParse({ mode: 'test', ...bad }).success,
      false,
      JSON.stringify(bad),
    );
});

test('the logged routes are exactly the public OpenAPI file’s /v1 paths', () => {
  const file = JSON.parse(
    readFileSync(
      new URL('../../../docs/api/public-openapi.json', import.meta.url),
      'utf8',
    ),
  );
  const paths = Object.keys(file.paths)
    .filter((p) => p.startsWith('/v1/'))
    .map((p) => p.replace(/\{(\w+)\}/g, ':$1'))
    .sort();
  assert.deepEqual([...PUBLIC_API_LOGGED_ROUTES].sort(), paths);
});

test('the test event is ping; the new error codes exist', () => {
  assert.equal(WEBHOOK_TEST_EVENT_TYPE, 'ping');
  for (const code of [
    'API_KEY_NOT_FOUND',
    'API_KEY_LIMIT',
    'WEBHOOK_TEST_ONLY',
  ])
    assert.ok(apiErrorCodes.includes(code), code);
});
