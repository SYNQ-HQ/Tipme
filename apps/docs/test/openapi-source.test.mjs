import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { OPENAPI_SOURCE } from '../lib/openapi-source.mjs';
import { forbiddenIn } from './forbidden.mjs';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const path = join(docs, OPENAPI_SOURCE);
const read = () => JSON.parse(readFileSync(path, 'utf8'));
const METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'patch',
  'head',
  'options',
  'trace',
];
const operations = (doc) =>
  Object.entries(doc.paths ?? {}).flatMap(([route, item]) =>
    METHODS.filter((m) => item[m]).map((m) => `${m.toUpperCase()} ${route}`),
  );

test('the reference reads one OpenAPI file, and it exists', () => {
  assert.equal(typeof OPENAPI_SOURCE, 'string');
  assert.ok(existsSync(path), path);
});

test('the document is OpenAPI 3.1 for the public host', () => {
  const doc = read();
  assert.match(doc.openapi, /^3\.1\./);
  assert.deepEqual(
    doc.servers.map((s) => s.url),
    ['https://open.usetipme.xyz'],
  );
});

test('the document has the first public routes, GET /v1/me and GET /v1/pages/{handle}', () => {
  const found = operations(read());
  assert.ok(found.includes('GET /v1/me'), found.join(', '));
  assert.ok(found.includes('GET /v1/pages/{handle}'), found.join(', '));
});

// The placeholder (until step 1's file) holds exactly the two routes, signed in with a bearer key.
test('the placeholder holds only those two routes, signed in with a bearer key', (t) => {
  const doc = read();
  if (!doc['x-placeholder']) return t.skip('the public API file is in use');
  assert.deepEqual(operations(doc).sort(), [
    'GET /v1/me',
    'GET /v1/pages/{handle}',
  ]);
  const schemes = Object.values(doc.components.securitySchemes);
  assert.ok(schemes.some((s) => s.type === 'http' && s.scheme === 'bearer'));
  const page =
    doc.paths['/v1/pages/{handle}'].get.responses['200'].content[
      'application/json'
    ].example.data;
  for (const amount of [page.minimum_tip, ...page.preset_amounts])
    assert.match(
      amount,
      /^[0-9]+$/,
      'money is integer minor units as a string',
    );
  assert.equal(page.currency, 'NGN');
});

test('the document names no provider and claims no approval', () => {
  assert.deepEqual(forbiddenIn(readFileSync(path, 'utf8')), []);
});
