import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiErrorCodes,
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_LIMIT_NAMES,
  TEST_MODE_WEBHOOK_ENDPOINTS,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_RETRY_DELAYS_MS,
  webhookEndpointCreateSchema,
  webhookEndpointUpdateSchema,
  webhookUrlShapeProblem,
} from '../dist/index.js';

// Public developer API step 5 (spec 2026-12-16-public-api-design, "Webhooks (outgoing, new)").

const MIN = 60_000;
const HOUR = 60 * MIN;

test('retries wait 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h, 24 h (the spec), nine tries in all', () => {
  assert.deepEqual(
    [...WEBHOOK_RETRY_DELAYS_MS],
    [
      MIN,
      5 * MIN,
      30 * MIN,
      2 * HOUR,
      6 * HOUR,
      12 * HOUR,
      24 * HOUR,
      24 * HOUR,
    ],
  );
  assert.equal(WEBHOOK_MAX_ATTEMPTS, 9);
});

test('live webhook endpoints by plan: Free 1, Pro 5, Business Pro 10; test endpoints 5 for all', () => {
  assert.ok(DEVELOPER_LIMIT_NAMES.includes('webhook_endpoints'));
  assert.equal(DEVELOPER_LIMIT_DEFAULTS.free.webhook_endpoints, 1);
  assert.equal(DEVELOPER_LIMIT_DEFAULTS.pro.webhook_endpoints, 5);
  assert.equal(DEVELOPER_LIMIT_DEFAULTS.business_pro.webhook_endpoints, 10);
  assert.equal(TEST_MODE_WEBHOOK_ENDPOINTS, 5);
});

test('a webhook URL is https with no user info or fragment', () => {
  assert.equal(webhookUrlShapeProblem('https://hooks.example.com/tipme'), null);
  for (const url of [
    'http://hooks.example.com/tipme',
    'http://localhost:3000/hook',
    'ftp://example.com',
    'https://user:pass@example.com/hook',
    'https://example.com/hook#x',
    'not a url',
    `https://example.com/${'a'.repeat(2050)}`,
  ])
    assert.equal(webhookUrlShapeProblem(url), 'url', url);
});

test('a webhook URL uses port 443 only, so the worker can never be used to scan other ports', () => {
  assert.equal(webhookUrlShapeProblem('https://hooks.example.com:443/x'), null);
  for (const url of [
    'https://hooks.example.com:8443/x',
    'https://hooks.example.com:80/x',
    'https://hooks.example.com:22/x',
    'https://93.184.215.14:6379/x',
  ])
    assert.equal(webhookUrlShapeProblem(url), 'url', url);
});

test('create: mode and URL required, every event by default, names by shape, at most 20', () => {
  const made = webhookEndpointCreateSchema.parse({
    mode: 'test',
    url: 'https://hooks.example.com/tipme',
  });
  assert.deepEqual(made.events, ['*']);
  assert.deepEqual(
    webhookEndpointCreateSchema.parse({
      mode: 'live',
      url: 'https://hooks.example.com/tipme',
      events: ['checkout.expired', 'some.future_event'],
    }).events,
    ['checkout.expired', 'some.future_event'],
  );
  for (const body of [
    { mode: 'test' },
    { mode: 'other', url: 'https://hooks.example.com' },
    { mode: 'test', url: 'http://hooks.example.com' },
    { mode: 'test', url: 'https://hooks.example.com', events: [] },
    { mode: 'test', url: 'https://hooks.example.com', events: ['Tip.Paid'] },
    {
      mode: 'test',
      url: 'https://hooks.example.com',
      events: ['*', 'tip.paid'],
    },
    {
      mode: 'test',
      url: 'https://hooks.example.com',
      events: ['tip.paid', 'tip.paid'],
    },
    {
      mode: 'test',
      url: 'https://hooks.example.com',
      events: Array.from({ length: 21 }, (_, i) => `a.e${'x'.repeat(i)}`),
    },
    { mode: 'test', url: 'https://hooks.example.com', secret: 'mine' },
  ])
    assert.equal(
      webhookEndpointCreateSchema.safeParse(body).success,
      false,
      JSON.stringify(body),
    );
});

test('update: at least one known field', () => {
  assert.equal(webhookEndpointUpdateSchema.safeParse({}).success, false);
  assert.equal(
    webhookEndpointUpdateSchema.safeParse({ mode: 'live' }).success,
    false,
  );
  assert.equal(
    webhookEndpointUpdateSchema.safeParse({ enabled: true }).success,
    true,
  );
});

test('the app API has the webhook endpoint error codes', () => {
  for (const code of [
    'WEBHOOK_ENDPOINT_NOT_FOUND',
    'WEBHOOK_ENDPOINT_LIMIT',
    'WEBHOOK_URL_REFUSED',
    'WEBHOOK_ENDPOINT_DISABLED',
  ])
    assert.ok(apiErrorCodes.includes(code), code);
});
