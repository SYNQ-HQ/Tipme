import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { publicApiEventSchema } from '../../packages/contracts/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  apiCheckoutPage,
  createApiCheckout,
  createApiKey,
  createTestCheckout,
  createWebhookEndpoint,
  DEMO_PROFILES,
  expireApiCheckouts,
  expireTestCheckouts,
  findApiKeyByHash,
  hashApiKey,
  listWebhookDeliveries,
  mailSealing,
  resendWebhookDelivery,
  seedDemoProfiles,
  sendWebhookTestEvent,
  testCheckoutPage,
} from '../../packages/database/dist/index.js';
import { handleDeveloperWebhooks } from '../../apps/worker/dist/handlers/developer-webhooks.js';
import { sendWebhook } from '../../apps/worker/dist/webhooks/transport.js';
import { MAIL_SEAL_KEY } from './helpers.mjs';

// Outgoing webhooks (public API step 5), end to end without the internet: events recorded by test
// and live checkouts, the job's run, the guarded sender and a local receiver standing in for a
// developer's server (a registered https name that a fake DNS points at it). The receiver checks
// each delivery with the very function the webhooks guide tells developers to copy.

const [ADA] = DEMO_PROFILES;
const sealing = mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const HOUR = 3_600_000;
const WEB = 'https://usetipme.xyz';
/** Every delivery names the body's version (owner, 18 Dec 2026). */
const VERSION = '2026-12-16';

// The guide's JavaScript check, run as a developer would run it.
const guide = readFileSync(
  new URL('../../apps/docs/content/docs/guides/webhooks.mdx', import.meta.url),
  'utf8',
);
const sampleFile = join(
  mkdtempSync(join(tmpdir(), 'tipme-whsample-')),
  'v.mjs',
);
// The fence also names its language tab (```js tab="JavaScript" …).
writeFileSync(sampleFile, /```js(?: [^\n]*)?\n([\s\S]*?)```/.exec(guide)[1]);
const { verifyTipMeSignature } = await import(pathToFileURL(sampleFile).href);

let database;
let server;
let port;
let received = [];
let answer = () => 200;
let reply = 'thanks';
const keys = {};

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  for (const mode of ['test', 'live']) {
    const { key } = await createApiKey(database.db, {
      userId: ADA.userId,
      name: `${mode} server`,
      mode,
      kind: 'secret',
      scopes: ['checkouts:write'],
    });
    keys[mode] = await findApiKeyByHash(database.db, hashApiKey(key));
  }
  server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      received.push({ path: request.url, headers: request.headers, body });
      response.writeHead(answer(body)).end(reply);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await database.close();
});
beforeEach(async () => {
  received = [];
  answer = () => 200;
  reply = 'thanks';
  await database.pool.query('DELETE FROM webhook_deliveries');
  await database.pool.query('DELETE FROM webhook_endpoints');
});

// Registered on port 443 (the only one allowed); the tests-only `port` reaches the local receiver.
const URL_OF = () => 'https://hooks.example.com/tipme';
const toReceiver = {
  request: http.request,
  get port() {
    return port;
  },
  isAllowed: () => true,
  lookup: async () => [{ address: '127.0.0.1', family: 4 }],
};
const run = (modes, transport = toReceiver) =>
  handleDeveloperWebhooks({
    db: database.db,
    sealing,
    webOrigin: WEB,
    openModes: async () => modes,
    send: (request) => sendWebhook(request, transport),
  });

async function testEvent() {
  const page = await testCheckoutPage(database.db, ADA.userId, 'ada');
  const now = new Date();
  const made = await createTestCheckout(database.db, {
    userId: ADA.userId,
    keyUuid: keys.test.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: 'Bola',
    message: 'A private note',
    returnUrl: null,
    metadata: {},
    now: new Date(now.getTime() - 2 * HOUR),
  });
  await expireTestCheckouts(database.db, new Date(now.getTime() + 1_000), {
    publicId: made.publicId,
  });
  return made;
}

async function liveEvent() {
  const page = await apiCheckoutPage(database.db, ADA.userId, 'ada');
  const now = new Date();
  const made = await createApiCheckout(database.db, {
    userId: ADA.userId,
    keyUuid: keys.live.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: null,
    message: null,
    returnUrl: null,
    metadata: {},
    now: new Date(now.getTime() - 2 * HOUR),
  });
  await expireApiCheckouts(database.db, new Date(now.getTime() + 1_000), {
    publicId: made.publicId,
  });
  return made;
}

test('a test event reaches a test endpoint signed as the guide checks it, and a live event does not', async () => {
  const { endpoint, secret } = await createWebhookEndpoint(
    database.db,
    sealing,
    {
      userId: ADA.userId,
      mode: 'test',
      url: URL_OF(),
      events: ['*'],
    },
  );
  const checkout = await testEvent();
  await liveEvent();
  const result = await run(['test', 'live']);
  assert.equal(result.sent, 1);
  assert.equal(result.succeeded, 1);
  assert.equal(received.length, 1);
  const [delivery] = received;
  assert.equal(delivery.path, '/tipme');
  assert.equal(delivery.headers.host, 'hooks.example.com');
  assert.equal(
    verifyTipMeSignature(
      delivery.body,
      delivery.headers['tipme-signature'],
      secret,
    ),
    true,
  );
  assert.equal(
    verifyTipMeSignature(
      delivery.body,
      delivery.headers['tipme-signature'],
      'tm_whsec_wrong',
    ),
    false,
  );
  const body = publicApiEventSchema.parse(JSON.parse(delivery.body));
  assert.equal(body.type, 'checkout.expired');
  assert.equal(body.mode, 'test');
  // The whole object, as GET /v1/events/{id} shows it: its status when the event was sent.
  assert.equal(body.data.object.id, checkout.publicId);
  assert.equal(body.data.object.status, 'expired');
  assert.equal(body.data.object.supporter_name, 'Bola');
  assert.equal(
    body.data.object.url,
    `${WEB}/test-checkout/${checkout.publicId}`,
  );
  assert.equal(delivery.headers['tipme-event-id'], body.id);
  assert.equal(delivery.headers['tipme-webhook-version'], VERSION);
  // Never the supporter's message, email or phone.
  assert.equal(body.data.object.message, null);
  assert.doesNotMatch(delivery.body, /private note|email|phone/i);
  const [logged] = await listWebhookDeliveries(
    database.db,
    ADA.userId,
    endpoint.id,
  );
  assert.equal(logged.status, 'succeeded');
  assert.equal(logged.lastStatusCode, 200);
  assert.equal(logged.lastResponse, 'thanks');
  // A second run sends nothing new.
  assert.equal((await run(['test', 'live'])).sent, 0);
});

test('a failing receiver leaves the delivery waiting for its first retry, a minute later', async () => {
  const { endpoint } = await createWebhookEndpoint(database.db, sealing, {
    userId: ADA.userId,
    mode: 'live',
    url: URL_OF(),
    events: ['checkout.expired'],
  });
  answer = () => 503;
  const before = Date.now();
  await liveEvent();
  const result = await run(['live']);
  assert.equal(result.failed, 1);
  const [logged] = await listWebhookDeliveries(
    database.db,
    ADA.userId,
    endpoint.id,
  );
  assert.equal(logged.status, 'pending');
  assert.equal(logged.attempts, 1);
  assert.equal(logged.lastStatusCode, 503);
  assert.equal(logged.lastError, 'http_status');
  const next = new Date(logged.nextAttemptAt).getTime();
  assert.ok(
    next >= before + 60_000 && next <= Date.now() + 60_000,
    logged.nextAttemptAt,
  );
  // Not due yet: the next run sends nothing.
  assert.equal((await run(['live'])).sent, 0);
});

test('the worker’s own sender refuses an internal address even when DNS points there', async () => {
  const { endpoint } = await createWebhookEndpoint(database.db, sealing, {
    userId: ADA.userId,
    mode: 'test',
    url: URL_OF(),
    events: ['*'],
  });
  await testEvent();
  const result = await run(['test'], {
    request: http.request,
    port,
    lookup: async () => [{ address: '127.0.0.1', family: 4 }],
  });
  assert.equal(result.failed, 1);
  assert.equal(received.length, 0);
  const [logged] = await listWebhookDeliveries(
    database.db,
    ADA.userId,
    endpoint.id,
  );
  assert.equal(logged.lastError, 'refused_address');
});

test('a receiver that answers with a NUL byte gets one recorded try, not a loop, and the run goes on', async () => {
  const { endpoint } = await createWebhookEndpoint(database.db, sealing, {
    userId: ADA.userId,
    mode: 'test',
    url: URL_OF(),
    events: ['*'],
  });
  await testEvent();
  answer = () => 500;
  reply = 'bad\u0000answer';
  const result = await run(['test']);
  assert.equal(result.sent, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.purged, 0);
  const [logged] = await listWebhookDeliveries(
    database.db,
    ADA.userId,
    endpoint.id,
  );
  assert.equal(logged.attempts, 1);
  assert.equal(logged.lastStatusCode, 500);
  assert.equal(logged.lastResponse, 'badanswer');
  // Its retry is a minute away: the next run doesn't send it again.
  assert.equal((await run(['test'])).sent, 0);
  assert.equal(received.length, 1);
});

test('a Resend sends the very bytes first sent, signed afresh, with the version header', async () => {
  const { endpoint, secret } = await createWebhookEndpoint(
    database.db,
    sealing,
    {
      userId: ADA.userId,
      mode: 'test',
      url: URL_OF(),
      events: ['*'],
    },
  );
  await testEvent();
  await run(['test']);
  assert.equal(received.length, 1);
  const [{ body: stored }] = (
    await database.pool.query('SELECT body FROM webhook_deliveries')
  ).rows;
  assert.equal(received[0].body, stored);
  // The object changes after it was sent; the resend still carries the status as it was.
  await database.pool.query(
    `UPDATE dev_test_checkouts SET metadata = '{"changed":"yes"}'`,
  );
  const [logged] = await listWebhookDeliveries(
    database.db,
    ADA.userId,
    endpoint.id,
  );
  await resendWebhookDelivery(database.db, ADA.userId, logged.id);
  await run(['test']);
  assert.equal(received.length, 2);
  const [first, again] = received;
  assert.equal(again.body, first.body);
  assert.equal(again.headers['tipme-webhook-version'], VERSION);
  assert.equal(
    verifyTipMeSignature(again.body, again.headers['tipme-signature'], secret),
    true,
  );
});

test('a test ping sends data.object null, signed, with the version header', async () => {
  const { endpoint, secret } = await createWebhookEndpoint(
    database.db,
    sealing,
    {
      userId: ADA.userId,
      mode: 'test',
      url: URL_OF(),
      events: ['tip.paid'],
    },
  );
  const sent = await sendWebhookTestEvent(database.db, ADA.userId, endpoint.id);
  await run(['test']);
  assert.equal(received.length, 1);
  const [ping] = received;
  assert.deepEqual(JSON.parse(ping.body), {
    object: 'event',
    id: sent.eventId,
    mode: 'test',
    type: 'ping',
    created_at: JSON.parse(ping.body).created_at,
    data: { object: null },
  });
  assert.equal(ping.headers['tipme-webhook-version'], VERSION);
  assert.equal(
    verifyTipMeSignature(ping.body, ping.headers['tipme-signature'], secret),
    true,
  );
});

test('the guide’s example body is a valid event', () => {
  const example = /## What we send[\s\S]*?```json\n([\s\S]*?)```/.exec(
    guide,
  )[1];
  const body = publicApiEventSchema.parse(JSON.parse(example));
  assert.equal(body.type, 'checkout.expired');
});
