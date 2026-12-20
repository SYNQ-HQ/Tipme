import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { GithubScanningKeys } from '../dist/public/github-keys.js';
import { verifyGithubSignature } from '../dist/public/github-signature.js';

// Public API step 10, Task 2: GitHub signs each secret scanning report with ECDSA P-256 over the
// exact body bytes (SHA-256, DER signature, base64). Its public keys come from its meta API.

const pair = () =>
  generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const ours = pair();
const theirs = pair();
const BODY = Buffer.from(
  '[{"token":"tm_live_sk_x","type":"tipme_live_secret_key","url":"https://github.com/a/b","source":"commit"}]',
);
const signed = (body, key = ours.privateKey) =>
  sign('sha256', body, { key, dsaEncoding: 'der' }).toString('base64');

test('a signature over the exact bytes passes', () => {
  assert.equal(verifyGithubSignature(BODY, signed(BODY), ours.publicKey), true);
});

test('the same JSON with other spacing fails', () => {
  const again = Buffer.from(
    JSON.stringify(JSON.parse(BODY.toString()), null, 1),
  );
  assert.equal(
    verifyGithubSignature(again, signed(BODY), ours.publicKey),
    false,
  );
});

test('a signature from another key fails', () => {
  assert.equal(
    verifyGithubSignature(
      BODY,
      signed(BODY, theirs.privateKey),
      ours.publicKey,
    ),
    false,
  );
});

test('garbage never throws', () => {
  assert.equal(
    verifyGithubSignature(BODY, '%%%not base64', ours.publicKey),
    false,
  );
  assert.equal(verifyGithubSignature(BODY, '', ours.publicKey), false);
  assert.equal(verifyGithubSignature(BODY, signed(BODY), 'not a pem'), false);
});

const listing = (...keys) => ({
  public_keys: keys.map(([id, key]) => ({
    key_identifier: id,
    key,
    is_current: true,
  })),
});

function stubFetch(answers) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetch, calls };
}

test('keyFor caches the list: one fetch for two calls', async () => {
  const stub = stubFetch([listing(['k1', ours.publicKey])]);
  const keys = new GithubScanningKeys({
    url: 'https://keys.example.test/list',
    token: 'gh-token',
    fetch: stub.fetch,
  });
  assert.equal(await keys.keyFor('k1'), ours.publicKey);
  assert.equal(await keys.keyFor('k1'), ours.publicKey);
  assert.equal(stub.calls.length, 1);
  assert.equal(stub.calls[0].url, 'https://keys.example.test/list');
  assert.equal(
    new Headers(stub.calls[0].init.headers).get('authorization'),
    'Bearer gh-token',
  );
});

test('reports arriving together on a cold cache share one fetch (review m3)', async () => {
  const stub = stubFetch([
    listing(['k1', ours.publicKey]),
    listing(['k1', ours.publicKey]),
    listing(['k1', ours.publicKey]),
  ]);
  const keys = new GithubScanningKeys({
    url: 'https://keys.example.test/list',
    fetch: stub.fetch,
  });
  const found = await Promise.all([
    keys.keyFor('k1'),
    keys.keyFor('k1'),
    keys.keyFor('k1'),
  ]);
  assert.deepEqual(found, [ours.publicKey, ours.publicKey, ours.publicKey]);
  assert.equal(stub.calls.length, 1);
});

test('an unknown id fetches again once a minute at most, then null', async () => {
  let now = 1_000_000;
  const stub = stubFetch([
    listing(['k1', ours.publicKey]),
    listing(['k1', ours.publicKey]),
    listing(['k1', ours.publicKey], ['k2', theirs.publicKey]),
  ]);
  const keys = new GithubScanningKeys({
    url: 'https://keys.example.test/list',
    fetch: stub.fetch,
    now: () => now,
  });
  assert.equal(await keys.keyFor('k1'), ours.publicKey);
  assert.equal(await keys.keyFor('k2'), null);
  assert.equal(stub.calls.length, 2, 'one refetch for the unknown id');
  assert.equal(await keys.keyFor('k2'), null);
  assert.equal(stub.calls.length, 2, 'not again within the minute');
  assert.equal(
    new Headers(stub.calls[0].init.headers).get('authorization'),
    null,
    'no token configured, none sent',
  );
  now += 61_000;
  assert.equal(await keys.keyFor('k2'), theirs.publicKey);
  assert.equal(stub.calls.length, 3);
});

test('a fetch error gives null', async () => {
  const stub = stubFetch([new Error('down')]);
  const keys = new GithubScanningKeys({
    url: 'https://keys.example.test/list',
    fetch: stub.fetch,
  });
  assert.equal(await keys.keyFor('k1'), null);
});

test('the list is fetched again after 24 hours', async () => {
  let now = 0;
  const stub = stubFetch([
    listing(['k1', ours.publicKey]),
    listing(['k1', theirs.publicKey]),
  ]);
  const keys = new GithubScanningKeys({
    url: 'https://keys.example.test/list',
    fetch: stub.fetch,
    now: () => now,
  });
  assert.equal(await keys.keyFor('k1'), ours.publicKey);
  now += 24 * 3_600_000 + 1;
  assert.equal(await keys.keyFor('k1'), theirs.publicKey);
});

test('while GitHub is down, at most one try a minute', async () => {
  let now = 0;
  const stub = stubFetch([new Error('down'), listing(['k1', ours.publicKey])]);
  const keys = new GithubScanningKeys({
    url: 'https://keys.example.test/list',
    fetch: stub.fetch,
    now: () => now,
  });
  assert.equal(await keys.keyFor('k1'), null);
  assert.equal(await keys.keyFor('k1'), null);
  assert.equal(stub.calls.length, 1);
  now += 60_000;
  assert.equal(await keys.keyFor('k1'), ours.publicKey);
});
