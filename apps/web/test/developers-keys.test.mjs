import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkKeyForm,
  defaultKeyForm,
  keyBody,
  keyCounts,
  keyLimit,
  rollEndsAt,
  splitKeys,
  withKind,
} from '../src/lib/developers/key-form.ts';

// Board D2 (Make a key, limit, roll): the form's defaults, what it sends, and the counts the
// stamps and the limit slip show (step 6a: expiring and revoked keys don't count).

const key = (o) => ({
  id: 'key_000000000000000000000001',
  name: 'Example shop server',
  mode: 'live',
  kind: 'secret',
  prefix: 'tm_live_sk_',
  last4: 'h3Kd',
  scopes: ['pages:read'],
  allowedOrigins: [],
  returnUrls: [],
  status: 'active',
  createdAt: '2026-12-15T08:00:00Z',
  lastUsedAt: null,
  pausedUntil: null,
  expiresAt: null,
  revokedAt: null,
  ...o,
});

test('a secret key starts with every scope but messages (board D2.4)', () => {
  const form = defaultKeyForm('test');
  assert.equal(form.mode, 'test');
  assert.equal(form.kind, 'secret');
  assert.deepEqual(form.scopes, [
    'pages:read',
    'checkouts:write',
    'tips:read',
    'balance:read',
    'payouts:read',
    'events:read',
  ]);
});

test('a publishable key keeps only its two scopes (board D2.5)', () => {
  const form = withKind(defaultKeyForm('test'), 'publishable');
  assert.deepEqual(form.scopes, ['pages:read', 'checkouts:write']);
  assert.equal(withKind(form, 'secret').scopes.length, 6);
});

test('the body: lines split, websites only for publishable, the code only for live', () => {
  const form = {
    ...withKind(defaultKeyForm('live'), 'publishable'),
    name: ' Tip button ',
    origins: 'https://shop.example.com\n\nhttp://localhost:3000',
    returnUrls: 'https://shop.example.com/thanks\n',
  };
  assert.deepEqual(keyBody(form, '123456'), {
    name: 'Tip button',
    mode: 'live',
    kind: 'publishable',
    scopes: ['pages:read', 'checkouts:write'],
    allowedOrigins: ['https://shop.example.com', 'http://localhost:3000'],
    returnUrls: ['https://shop.example.com/thanks'],
    emailCode: '123456',
  });
  const secret = {
    ...defaultKeyForm('test'),
    name: 'S',
    origins: 'https://x.example',
  };
  const body = keyBody(secret);
  assert.equal('allowedOrigins' in body, false);
  assert.equal('emailCode' in body, false);
});

test('the form is checked before any code is sent', () => {
  assert.deepEqual(checkKeyForm({ ...defaultKeyForm('live'), name: '' }), [
    'name',
  ]);
  assert.deepEqual(
    checkKeyForm({
      ...defaultKeyForm('test'),
      name: 'x'.repeat(61),
      scopes: [],
    }),
    ['name', 'scopes'],
  );
  assert.deepEqual(checkKeyForm({ ...defaultKeyForm('live'), name: 'ok' }), []);
});

test('working keys first, ended ones apart', () => {
  const list = [
    key({ id: 'a', status: 'active' }),
    key({ id: 'b', status: 'revoked', revokedAt: '2026-12-14T08:00:00Z' }),
    key({ id: 'c', status: 'expiring', expiresAt: '2026-12-18T10:00:00Z' }),
  ];
  const { working, ended } = splitKeys(list);
  assert.deepEqual(
    working.map((k) => k.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    ended.map((k) => k.id),
    ['b'],
  );
});

test('counts against the plan skip expiring and revoked keys', () => {
  const list = [
    key({ kind: 'secret' }),
    key({ kind: 'secret', status: 'expiring' }),
    key({ kind: 'secret', status: 'revoked' }),
    key({ kind: 'publishable' }),
  ];
  assert.deepEqual(keyCounts(list), { secret: 1, publishable: 1 });
});

test('the limit: Free 2 live secret keys', () => {
  const plans = {
    free: { live_secret_keys: 2, live_publishable_keys: 2 },
    pro: { live_secret_keys: 10, live_publishable_keys: 10 },
    business_pro: { live_secret_keys: 20, live_publishable_keys: 20 },
  };
  const usage = { plan: 'free', plans };
  const two = [key({}), key({ id: 'x' })];
  assert.deepEqual(keyLimit(two, usage, 'secret'), {
    held: 2,
    cap: 2,
    full: true,
    plan: 'free',
    proCap: 10,
  });
  assert.equal(keyLimit(two, usage, 'publishable').full, false);
  assert.equal(keyLimit([key({})], usage, 'secret').full, false);
  assert.equal(keyLimit(two, null, 'secret'), null);
});

test('a roll already running ends when the other key of its kind stops', () => {
  const list = [
    key({ id: 'a' }),
    key({ id: 'b', status: 'expiring', expiresAt: '2026-12-18T10:02:00Z' }),
    key({
      id: 'c',
      kind: 'publishable',
      status: 'expiring',
      expiresAt: '2026-12-19T00:00:00Z',
    }),
  ];
  assert.equal(rollEndsAt(list, list[0]), '2026-12-18T10:02:00Z');
  assert.equal(rollEndsAt([key({ id: 'a' })], key({ id: 'a' })), null);
});

// Fix round 1, I1: a failed-payment pause holds every live key of the account (step 6a, m1), so
// D2 says it once, with the time it ends.
test('livePause: the latest end of a pause among working live keys, else null', async () => {
  const { livePause } = await import('../src/lib/developers/key-form.ts');
  assert.equal(livePause([]), null);
  assert.equal(livePause([key({ pausedUntil: null })]), null);
  assert.equal(
    livePause([
      key({ id: 'a', pausedUntil: '2026-12-19T10:00:00.000Z' }),
      key({ id: 'b', pausedUntil: '2026-12-19T11:00:00.000Z' }),
      key({ id: 'c', mode: 'test', pausedUntil: '2026-12-20T11:00:00.000Z' }),
      key({
        id: 'd',
        status: 'revoked',
        pausedUntil: '2026-12-21T11:00:00.000Z',
      }),
    ]),
    '2026-12-19T11:00:00.000Z',
  );
});
