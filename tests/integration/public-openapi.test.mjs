import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { PUBLIC_API_ERROR_CODES } from '../../packages/contracts/dist/index.js';
import {
  buildPublicOpenApi,
  createPublicOpenApiApp,
} from '../../apps/api/dist/public/openapi.js';

// The public developer API's own OpenAPI file (spec 2026-12-16-public-api-design, "Public OpenAPI"):
// generated from the public Nest app, so it lists exactly what the public host answers, with the key
// guard's kinds and scopes, and the public error codes, never the internal ones.

let app;
let document;
before(async () => {
  app = await createPublicOpenApiApp();
  document = buildPublicOpenApi(app);
});
after(async () => {
  await app.close();
});

function registeredRoutes() {
  const express = app.getHttpAdapter().getInstance();
  const routes = new Set();
  for (const layer of express.router.stack) {
    if (!layer.route) continue;
    for (const [method, on] of Object.entries(layer.route.methods))
      if (on && method !== '_all')
        routes.add(
          `${method.toUpperCase()} ${layer.route.path.replace(/:(\w+)/g, '{$1}')}`,
        );
  }
  return routes;
}

test('every route the public app answers is documented, and nothing else is', () => {
  const documented = new Set();
  for (const [path, item] of Object.entries(document.paths))
    for (const method of Object.keys(item))
      documented.add(`${method.toUpperCase()} ${path}`);
  // GitHub secret scanning's endpoint (step 10) is GitHub's, not part of the API: served, not documented.
  const served = [...registeredRoutes()].filter(
    (route) => route !== 'POST /github/secret-scanning',
  );
  assert.ok(registeredRoutes().has('POST /github/secret-scanning'));
  assert.deepEqual([...documented].sort(), served.sort());
  assert.ok(documented.has('GET /v1/me'));
  assert.ok(documented.has('GET /v1/pages/{handle}'));
});

test('no internal route is in the public file', () => {
  const internal = JSON.parse(
    readFileSync(new URL('../../docs/api/openapi.json', import.meta.url)),
  );
  // By method and path: the public host is its own app, so a shared path with another method (the
  // app's POST /v1/events for visitor analytics, the public GET /v1/events) is not a leak.
  for (const [path, item] of Object.entries(document.paths)) {
    assert.doesNotMatch(path, /^\/v1\/(ops|auth|me\/)/, path);
    if (path.startsWith('/v1/'))
      for (const method of Object.keys(item))
        assert.equal(
          internal.paths[path]?.[method],
          undefined,
          `${method.toUpperCase()} ${path} is internal`,
        );
  }
});

test('key routes show the key, its kinds and scopes; health is open', () => {
  const page = document.paths['/v1/pages/{handle}'].get;
  assert.deepEqual(page.security, [{ apiKey: [] }]);
  assert.deepEqual(page['x-tipme-scopes'], ['pages:read']);
  assert.deepEqual(page['x-tipme-key-kinds'], ['secret', 'publishable']);
  assert.equal(page.operationId, 'Pages.page');
  const body = page.responses['200'].content['application/json'].schema;
  assert.deepEqual(Object.keys(body.properties.data.properties).sort(), [
    'currency',
    'handle',
    'minimum_amount',
    'name',
    'object',
    'photo_url',
    'preset_amounts',
    'tipping_open',
    'url',
  ]);
  const me = document.paths['/v1/me'].get;
  assert.deepEqual(me['x-tipme-key-kinds'], ['secret']);
  assert.equal(document.paths['/health/live'].get['x-tipme-access'], 'public');
  assert.equal(document.paths['/health/live'].get.security, undefined);
  assert.equal(document.components.securitySchemes.apiKey.scheme, 'bearer');
});

test('errors are the public shape with the public codes only', () => {
  const error =
    document.components.schemas.ErrorResponse.properties.error.properties;
  assert.deepEqual(error.code.enum, [...PUBLIC_API_ERROR_CODES]);
  assert.ok(error.request_id && error.doc_url);
  assert.equal(error.reference, undefined);
  assert.doesNotMatch(JSON.stringify(document), /bachs/i);
});

test('the committed docs/api/public-openapi.json is current', () => {
  const committed = readFileSync(
    new URL('../../docs/api/public-openapi.json', import.meta.url),
    'utf8',
  );
  assert.equal(committed, `${JSON.stringify(document, null, 2)}\n`);
});
