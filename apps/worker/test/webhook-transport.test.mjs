import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { signWebhookBody } from '../dist/webhooks/signing.js';
import { sendWebhook } from '../dist/webhooks/transport.js';

// Outgoing webhooks (public API step 5; spec "Webhooks", Signing and Safety). A local receiver
// stands in for a developer's server: nothing here leaves this machine. The strict defaults refuse
// it (loopback); tests that need to reach it say so, and give a fake DNS for a public-looking name.

const BODY = '{"id":"evt_1","object":"event","type":"checkout.expired"}';
const NOW = new Date('2026-12-17T12:00:00Z');
const T = NOW.getTime() / 1000;
const hex = (secret, t = T, body = BODY) =>
  createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

test('the signature is t and one v1 per secret, the newest first, over "<t>.<raw body>"', () => {
  assert.equal(signWebhookBody(BODY, ['new'], NOW), `t=${T},v1=${hex('new')}`);
  assert.equal(
    signWebhookBody(BODY, ['new', 'old'], NOW),
    `t=${T},v1=${hex('new')},v1=${hex('old')}`,
  );
  assert.throws(() => signWebhookBody(BODY, [], NOW));
});

let server;
let port;
const seen = [];
const routes = new Map();
before(async () => {
  server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      seen.push({ url: request.url, headers: request.headers, body });
      (routes.get(request.url) ?? ((_, res) => res.writeHead(204).end()))(
        request,
        response,
      );
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

/**
 * A registered https URL (port 443, the only one allowed) whose name the fake DNS points at the
 * local receiver; the tests-only `port` option sends the connection to the receiver's port.
 */
const urlFor = (path) => `https://hooks.example.com${path}`;
const local = {
  request: http.request,
  get port() {
    return port;
  },
  isAllowed: () => true,
  lookup: async (host) => {
    assert.equal(host, 'hooks.example.com');
    return [{ address: '127.0.0.1', family: 4 }];
  },
};
const send = (path, options = {}) =>
  sendWebhook(
    {
      url: urlFor(path),
      body: BODY,
      headers: {
        'TipMe-Signature': signWebhookBody(BODY, ['whsec'], NOW),
        'TipMe-Event-Id': 'evt_1',
      },
    },
    { ...local, ...options },
  );

test('a 2xx is a success; the receiver gets the exact body, JSON, the signature and the event id', async () => {
  const outcome = await send('/ok');
  assert.deepEqual(outcome, {
    ok: true,
    statusCode: 204,
    error: null,
    response: '',
  });
  const request = seen.find((entry) => entry.url === '/ok');
  assert.equal(request.body, BODY);
  assert.equal(request.headers['content-type'], 'application/json');
  assert.equal(request.headers['user-agent'], 'TipMe-Webhooks/1');
  assert.equal(request.headers['tipme-event-id'], 'evt_1');
  assert.equal(request.headers['tipme-signature'], `t=${T},v1=${hex('whsec')}`);
  assert.equal(request.headers.cookie, undefined);
});

test('a 500 is a failure with its status and the start of the answer', async () => {
  routes.set('/fail', (_, res) => res.writeHead(500).end('broken'));
  assert.deepEqual(await send('/fail'), {
    ok: false,
    statusCode: 500,
    error: 'http_status',
    response: 'broken',
  });
});

test('a redirect is never followed', async () => {
  routes.set('/moved', (_, res) =>
    res.writeHead(302, { location: '/ok-after-redirect' }).end(),
  );
  const outcome = await send('/moved');
  assert.equal(outcome.ok, false);
  assert.equal(outcome.statusCode, 302);
  assert.equal(outcome.error, 'redirect');
  assert.equal(
    seen.some((entry) => entry.url === '/ok-after-redirect'),
    false,
  );
});

test('only the first 1 KB of a large answer is read and kept', async () => {
  routes.set('/large', (_, res) => {
    res.writeHead(200);
    res.end('x'.repeat(5_000_000));
  });
  const outcome = await send('/large');
  assert.equal(outcome.ok, true);
  assert.equal(outcome.response.length, 1024);
});

test('an answer slower than the limit is a timeout', async () => {
  routes.set('/slow', (_, res) =>
    setTimeout(() => res.writeHead(200).end(), 2_000),
  );
  const started = Date.now();
  const outcome = await send('/slow', { timeoutMs: 200 });
  assert.equal(outcome.error, 'timeout');
  assert.equal(outcome.ok, false);
  assert.ok(Date.now() - started < 1_500);
});

test('by default a loopback, private or metadata address is refused before connecting', async () => {
  const before = seen.length;
  for (const address of ['127.0.0.1', '10.0.0.7', '169.254.169.254', '::1']) {
    const outcome = await send('/never', {
      isAllowed: undefined,
      lookup: async () => [{ address, family: address.includes(':') ? 6 : 4 }],
    });
    assert.deepEqual(
      outcome,
      { ok: false, statusCode: null, error: 'refused_address', response: null },
      address,
    );
  }
  // One private answer among public ones refuses it too.
  const mixed = await send('/never', {
    isAllowed: undefined,
    lookup: async () => [
      { address: '93.184.215.14', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ],
  });
  assert.equal(mixed.error, 'refused_address');
  // An IP literal in the URL is checked without a lookup.
  const literal = await sendWebhook(
    { url: 'https://127.0.0.1/never', body: BODY, headers: {} },
    {
      request: http.request,
      port,
      lookup: async () => assert.fail('no lookup'),
    },
  );
  assert.equal(literal.error, 'refused_address');
  assert.equal(seen.length, before);
});

test('a name that does not resolve is dns_failed; a closed port is connection_failed', async () => {
  const dns = await send('/x', {
    lookup: async () => {
      throw Object.assign(new Error('nx'), { code: 'ENOTFOUND' });
    },
  });
  assert.equal(dns.error, 'dns_failed');
  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const closedPort = closed.address().port;
  await new Promise((resolve) => closed.close(resolve));
  const refused = await sendWebhook(
    { url: 'https://hooks.example.com/x', body: BODY, headers: {} },
    { ...local, port: closedPort },
  );
  assert.equal(refused.error, 'connection_failed');
});

test('the connection goes to the address that was checked, not a second lookup', async () => {
  let lookups = 0;
  const outcome = await send('/pinned', {
    lookup: async () => {
      lookups += 1;
      return [{ address: '127.0.0.1', family: 4 }];
    },
  });
  assert.equal(outcome.ok, true);
  assert.equal(lookups, 1);
  const request = seen.find((entry) => entry.url === '/pinned');
  assert.equal(request.headers.host, 'hooks.example.com');
});

test('a URL with a port other than 443 is refused before any lookup or connection', async () => {
  const before = seen.length;
  for (const url of [
    `https://hooks.example.com:${port}/x`,
    'https://hooks.example.com:8443/x',
    'https://93.184.215.14:6379/x',
  ]) {
    const outcome = await sendWebhook(
      { url, body: BODY, headers: {} },
      { ...local, lookup: async () => assert.fail('no lookup') },
    );
    assert.deepEqual(
      outcome,
      { ok: false, statusCode: null, error: 'refused_address', response: null },
      url,
    );
  }
  assert.equal(seen.length, before);
});

test('a DNS lookup that never answers is a timeout within the same limit', async () => {
  const started = Date.now();
  const outcome = await send('/never', {
    timeoutMs: 200,
    lookup: () => new Promise(() => {}),
  });
  assert.deepEqual(outcome, {
    ok: false,
    statusCode: null,
    error: 'timeout',
    response: null,
  });
  assert.ok(Date.now() - started < 1_500);
});
