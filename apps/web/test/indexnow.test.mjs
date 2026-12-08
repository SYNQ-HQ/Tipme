import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexNowKey, indexNowKeyFile } from '../src/lib/indexnow.ts';

// IndexNow: the key file proves to search engines that a ping for this site comes from its owner.
// It is served only while indexing is on, and every other case looks exactly like an unknown page.
const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const on = { SITE_INDEXING: 'on', INDEXNOW_KEY: KEY };

test('a valid key is 8 to 128 letters, digits or dashes; anything else turns the feature off', () => {
  assert.equal(indexNowKey(on), KEY);
  assert.equal(indexNowKey({ INDEXNOW_KEY: 'abcd-123' }), 'abcd-123');
  assert.equal(indexNowKey({ INDEXNOW_KEY: 'A'.repeat(128) }), 'A'.repeat(128));
  for (const bad of [
    undefined,
    '',
    'abc1234',
    'A'.repeat(129),
    'abcd_1234',
    'abcd.1234',
    'abcd 1234',
    ` ${KEY}`,
    `${KEY}\n`,
    'abcd/1234',
  ])
    assert.equal(indexNowKey({ INDEXNOW_KEY: bad }), null, String(bad));
});

test('the key file answers the key only for an exact GET or HEAD of /<key>.txt while indexing is on', () => {
  assert.equal(indexNowKeyFile(`/${KEY}.txt`, 'GET', on), KEY);
  assert.equal(indexNowKeyFile(`/${KEY}.txt`, 'HEAD', on), KEY);
});

test('indexing off, or a preview copy behind the password, serves no key file', () => {
  assert.equal(
    indexNowKeyFile(`/${KEY}.txt`, 'GET', { INDEXNOW_KEY: KEY }),
    null,
  );
  assert.equal(
    indexNowKeyFile(`/${KEY}.txt`, 'GET', { ...on, SITE_INDEXING: 'true' }),
    null,
  );
  assert.equal(
    indexNowKeyFile(`/${KEY}.txt`, 'GET', { ...on, PREVIEW_PASSWORD: 'x' }),
    null,
  );
});

test('no key or an invalid key serves nothing, even at the path it would have had', () => {
  assert.equal(
    indexNowKeyFile('/abcd_1234.txt', 'GET', {
      SITE_INDEXING: 'on',
      INDEXNOW_KEY: 'abcd_1234',
    }),
    null,
  );
  assert.equal(
    indexNowKeyFile('/undefined.txt', 'GET', { SITE_INDEXING: 'on' }),
    null,
  );
  assert.equal(indexNowKeyFile('/.txt', 'GET', { SITE_INDEXING: 'on' }), null);
});

test('any other name, case, place or method is left to the not-found page', () => {
  for (const path of [
    '/abcdef12345.txt',
    `/${KEY.toUpperCase()}.txt`,
    `/${KEY}.TXT`,
    `/${KEY}.txt/`,
    `/x/${KEY}.txt`,
    `/${KEY}`,
    `/${KEY}.txt.txt`,
    `//${KEY}.txt`,
    `/${KEY.slice(1)}.txt`,
    '/',
  ])
    assert.equal(indexNowKeyFile(path, 'GET', on), null, path);
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'get'])
    assert.equal(indexNowKeyFile(`/${KEY}.txt`, method, on), null, method);
});
