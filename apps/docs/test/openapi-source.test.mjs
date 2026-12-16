import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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

test('the reference reads the public API file the API generates', () => {
  assert.equal(
    path,
    resolve(docs, '..', '..', 'docs', 'api', 'public-openapi.json'),
  );
  assert.ok(existsSync(path), path);
});

test('the document is OpenAPI 3.1', () => {
  assert.match(read().openapi, /^3\.1\./);
});

test('the document has the first public routes, GET /v1/me and GET /v1/pages/{handle}', () => {
  const found = operations(read());
  assert.ok(found.includes('GET /v1/me'), found.join(', '));
  assert.ok(found.includes('GET /v1/pages/{handle}'), found.join(', '));
});

test('keys are sent as a bearer token', () => {
  const schemes = Object.values(read().components?.securitySchemes ?? {});
  assert.ok(schemes.some((s) => s.type === 'http' && s.scheme === 'bearer'));
});

test('the document names no provider and claims no approval', () => {
  assert.deepEqual(forbiddenIn(readFileSync(path, 'utf8')), []);
});
