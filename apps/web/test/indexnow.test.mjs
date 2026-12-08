import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  indexNowKey,
  indexNowKeyFile,
  indexNowResponse,
} from '../src/lib/indexnow.ts';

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

// The proxy serves the key file through indexNowResponse: a description of the answer, or null to
// leave the request to the app (which then gives the normal not-found page).
test('indexNowResponse: 200 text/plain with the key for GET, no body for HEAD', () => {
  const get = indexNowResponse(`/${KEY}.txt`, 'GET', on);
  assert.deepEqual(get, {
    status: 200,
    body: KEY,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  });
  const head = indexNowResponse(`/${KEY}.txt`, 'HEAD', on);
  assert.equal(head?.status, 200);
  assert.equal(head?.body, null);
  assert.deepEqual(head?.headers, get?.headers);
});

test('indexNowResponse: null (the normal not-found page) for every other case', () => {
  const cases = [
    ['indexing off', `/${KEY}.txt`, 'GET', { INDEXNOW_KEY: KEY }],
    [
      'preview password',
      `/${KEY}.txt`,
      'GET',
      { ...on, PREVIEW_PASSWORD: 'x' },
    ],
    ['key unset', `/${KEY}.txt`, 'GET', { SITE_INDEXING: 'on' }],
    [
      'key invalid',
      '/abcd_1234.txt',
      'GET',
      { SITE_INDEXING: 'on', INDEXNOW_KEY: 'abcd_1234' },
    ],
    ['wrong name', '/abcdef12345.txt', 'GET', on],
    ['POST', `/${KEY}.txt`, 'POST', on],
  ];
  for (const [label, path, method, env] of cases)
    assert.equal(indexNowResponse(path, method, env), null, label);
});

test('the proxy serves the key file through indexNowResponse, before the legacy and short links', () => {
  const source = readFileSync(
    new URL('../src/proxy.ts', import.meta.url),
    'utf8',
  );
  const call =
    /indexNowResponse\(\s*request\.nextUrl\.pathname,\s*request\.method,\s*process\.env,?\s*\)/;
  assert.match(source, call);
  assert.match(
    source,
    /new NextResponse\(\w+\.body, \{\s*status: \w+\.status,\s*headers: \w+\.headers,?\s*\}\)/,
  );
  assert.ok(
    source.search(call) < source.indexOf('legacyProfileTarget('),
    'the key file is checked before legacy profile links',
  );
  assert.ok(
    source.search(call) > source.indexOf('launchDecision('),
    'the key file stays behind the launch gate',
  );
});
