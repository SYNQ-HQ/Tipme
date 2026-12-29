import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tryItKeyNote, tryItRequest } from '../lib/try-it.mjs';

const TEST = 'tm_test_sk_abc';
const LIVE = 'tm_live_sk_abc';
const get = () => ({ method: 'GET', headers: new Headers() });
const post = (headers = {}) => ({
  method: 'POST',
  headers: new Headers(headers),
  body: '{}',
});

test('the key goes in the Authorization header of a request, and nowhere else', () => {
  const sent = tryItRequest(` ${TEST} `, get());
  assert.equal(sent.headers.get('authorization'), `Bearer ${TEST}`);
  assert.equal(sent.credentials, 'omit');
});

test('a live key reads, and never starts a checkout', () => {
  assert.equal(
    tryItRequest(LIVE, get()).headers.get('authorization'),
    `Bearer ${LIVE}`,
  );
  assert.throws(() => tryItRequest(LIVE, post()), /test key/);
  assert.throws(
    () => tryItRequest('tm_live_pk_abc', post()),
    /real payment link/,
  );
});

test('no key, or something that is no TipMe key, is never sent', () => {
  for (const key of [
    '',
    '  ',
    'whsec_abc',
    'sk_live_abc',
    'tm_live_',
    'Bearer x',
  ])
    assert.throws(() => tryItRequest(key, get()), /TipMe key/, key);
});

test('each new checkout gets its own Idempotency-Key, and a typed one is kept', () => {
  const key = (init) => init.headers.get('idempotency-key');
  const one = key(tryItRequest(TEST, post()));
  const two = key(
    tryItRequest(TEST, post({ 'Idempotency-Key': 'order-1042-1' })),
  );
  assert.match(one, /^[0-9a-f-]{36}$/);
  assert.match(two, /^[0-9a-f-]{36}$/);
  assert.notEqual(one, two);
  assert.equal(
    key(tryItRequest(TEST, post({ 'Idempotency-Key': 'mine' }))),
    'mine',
  );
  assert.equal(key(tryItRequest(TEST, get())), null);
});

test('the note under the key says what that key does here', () => {
  assert.match(tryItKeyNote('', 'get'), /test key/);
  assert.match(tryItKeyNote(TEST, 'post'), /no real money/i);
  assert.match(tryItKeyNote(LIVE, 'get'), /your real data/i);
  assert.match(tryItKeyNote(LIVE, 'post'), /real payment link/);
  assert.match(tryItKeyNote('hello', 'get'), /TipMe key/);
});

test('the page never saves a key', () => {
  for (const file of ['lib/try-it.mjs', 'components/try-it-key.tsx']) {
    const code = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /localStorage|sessionStorage|document\.cookie/);
  }
});
