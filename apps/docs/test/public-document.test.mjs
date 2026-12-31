import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { OPENAPI_SOURCE } from '../lib/openapi-source.mjs';
import { OPERATION_TEXT, publicDocument } from '../lib/public-document.mjs';
import { forbiddenIn } from './forbidden.mjs';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = () =>
  JSON.parse(readFileSync(join(docs, OPENAPI_SOURCE), 'utf8'));
const METHODS = ['get', 'put', 'post', 'delete', 'patch'];
const operations = (doc) =>
  Object.entries(doc.paths).flatMap(([route, item]) =>
    METHODS.filter((m) => item[m]).map((m) => ({
      route,
      method: m,
      op: item[m],
    })),
  );

test('the reference shows only /v1 routes, never the health checks', () => {
  const doc = publicDocument(source());
  assert.ok(Object.keys(doc.paths).length > 0);
  for (const route of Object.keys(doc.paths)) assert.match(route, /^\/v1\//);
});

test('the reference names the public host', () => {
  assert.deepEqual(publicDocument(source()).servers, [
    { url: 'https://open.usetipme.xyz' },
  ]);
});

test('every route has a plain summary and description, and the API file wins where it has its own', () => {
  for (const { route, op } of operations(publicDocument(source()))) {
    assert.match(op.summary ?? '', /^[A-Z][a-z]/, route);
    assert.ok((op.description ?? '').length > 20, route);
  }
  const own = { ...source() };
  own.paths = {
    '/v1/me': {
      get: { operationId: 'Me.me', summary: 'Own words', responses: {} },
    },
  };
  assert.equal(publicDocument(own).paths['/v1/me'].get.summary, 'Own words');
});

test('a route the docs have no words for still shows, under its path', () => {
  const doc = {
    openapi: '3.1.0',
    info: { title: 'x', version: '1' },
    paths: { '/v1/new': { get: { operationId: 'New.thing', responses: {} } } },
  };
  assert.equal(publicDocument(doc).paths['/v1/new'].get.summary, 'GET /v1/new');
});

test('the build note in the description is left out of the public text', () => {
  const text = publicDocument(source()).info.description;
  assert.doesNotMatch(text, /generated|pnpm/i);
  assert.match(text, /Bearer/);
});

test('the docs words name no provider and claim no approval', () => {
  assert.deepEqual(forbiddenIn(JSON.stringify(OPERATION_TEXT)), []);
  assert.deepEqual(forbiddenIn(JSON.stringify(publicDocument(source()))), []);
});

test('the input is not changed', () => {
  const input = source();
  const before = JSON.stringify(input);
  publicDocument(input);
  assert.equal(JSON.stringify(input), before);
});

test('reference pages are named by method and path, lower case, without /v1', async () => {
  const { referenceSlug } = await import('../lib/public-document.mjs');
  assert.equal(referenceSlug('get', '/v1/me'), 'get-me');
  assert.equal(referenceSlug('get', '/v1/pages/{handle}'), 'get-pages-handle');
  assert.equal(referenceSlug('POST', '/v1/checkouts'), 'post-checkouts');
  assert.equal(
    referenceSlug('get', '/v1/tips/{id}/events'),
    'get-tips-id-events',
  );
});

// G1 item 3 (18 Dec 2026): the balance's `held` now counts what a dispute holds and what a refund
// is about to take back, as the dashboard's On hold does. The reference says what each field is,
// and What's new says what changed.
test('the balance reference says what held counts, and What’s new says it changed', () => {
  const balance =
    source().paths['/v1/balance'].get.responses['200'].content[
      'application/json'
    ].schema.properties.data.properties;
  assert.match(balance.held.description ?? '', /dispute/);
  assert.match(balance.held.description ?? '', /refund/);
  assert.match(balance.waiting.description ?? '', /confirm/);
  assert.match(balance.available.description ?? '', /withdrawn now/);
  const news = readFileSync(join(docs, 'content/docs/whats-new.mdx'), 'utf8');
  assert.match(news, /`held`[^\n]*dispute/);
  assert.deepEqual(forbiddenIn(JSON.stringify(balance) + news), []);
});

// A key works for its owner's one creator page (ownPageOf in api-keys.ts), never "any public page".
test('the reference says which page a key can read', () => {
  const words = JSON.stringify(OPERATION_TEXT);
  assert.doesNotMatch(words, /your own pages|a public tip page/i);
  assert.match(OPERATION_TEXT['Pages.page'].summary, /your tip page/i);
});

// The API file marks it x-tipme-idempotency-key, which no tool reads: without a real header the
// example request on the page, and any client made from /openapi.json, was refused.
test('every POST shows the Idempotency-Key header it needs', () => {
  const shown = publicDocument(source());
  for (const item of Object.values(shown.paths)) {
    const header = item.post?.parameters?.find(
      (p) => p.name === 'Idempotency-Key',
    );
    if (!item.post) continue;
    assert.equal(header?.in, 'header');
    assert.equal(header.required, true);
    assert.equal(header.schema.type, 'string');
  }
  assert.ok(shown.paths['/v1/checkouts'].post.parameters);
});

// "Try it" and every code sample start from this: the library's own guess sends "string" as the amount,
// which the API refuses.
test('the checkout example is one the API takes, once the page is yours', () => {
  const { example, schema } =
    publicDocument(source()).paths['/v1/checkouts'].post.requestBody.content[
      'application/json'
    ];
  assert.deepEqual(Object.keys(example ?? {}), schema.required);
  assert.match(example.amount, new RegExp(schema.properties.amount.pattern));
  assert.equal(example.currency, schema.properties.currency.const);
});
