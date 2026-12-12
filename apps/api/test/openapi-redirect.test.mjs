import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOpenApi, createOpenApiApp } from '../dist/openapi/document.js';

test('the referral link is documented as a 302 with a Location header and its next parameter', async () => {
  const app = await createOpenApiApp();
  let get;
  try {
    get = buildOpenApi(app).paths['/v1/referrals/r/{code}'].get;
  } finally {
    await app.close();
  }
  assert.ok(get.responses['302'], 'has a 302');
  assert.equal(get.responses['200'], undefined);
  assert.match(get.responses['302'].description, /redirects to next/);
  assert.equal(get.responses['302'].headers.Location.schema.type, 'string');
  assert.equal(get.responses['302'].content, undefined);
  const next = get.parameters.find(
    (p) => p.name === 'next' && p.in === 'query',
  );
  assert.ok(next, 'has a next query parameter');
  assert.equal(next.required, false);
  assert.equal(next.schema.type, 'string');
  assert.equal(get['x-tipme-rate-limit'], 'referral_visits (page loads only)');
});
