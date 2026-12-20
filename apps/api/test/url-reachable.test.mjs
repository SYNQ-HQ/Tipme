import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { checkReachable } from '../dist/ops/url-reachable.js';

// Fix round 1 (spec gap, Plan Task 10): Ops checks an app's website and privacy page are reachable,
// under the webhook safety rules: https on 443 only, public addresses only, the checked address is the
// one connected to, no redirect followed, one time limit.

const lookupTo = (address) => async () => [{ address, family: 4 }];

async function receiver(status) {
  const server = http.createServer((req, res) => {
    res.writeHead(
      status,
      status === 302 ? { location: 'https://x.example' } : {},
    );
    res.end('hello');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { server, port: server.address().port };
}

test('a public https page that answers 2xx is reachable', async (t) => {
  const { server, port } = await receiver(200);
  t.after(() => server.close());
  const result = await checkReachable('https://books.example.com/privacy', {
    lookup: lookupTo('127.0.0.1'),
    isAllowed: () => true,
    request: http.request,
    port,
  });
  assert.deepEqual(result, { reachable: true, status: 200, problem: null });
});

test('a 404 or a redirect is not reachable, and says why', async (t) => {
  const missing = await receiver(404);
  const moved = await receiver(302);
  t.after(() => {
    missing.server.close();
    moved.server.close();
  });
  const options = (port) => ({
    lookup: lookupTo('127.0.0.1'),
    isAllowed: () => true,
    request: http.request,
    port,
  });
  assert.deepEqual(
    await checkReachable('https://books.example.com/x', options(missing.port)),
    { reachable: false, status: 404, problem: 'http_status' },
  );
  assert.deepEqual(
    await checkReachable('https://books.example.com/x', options(moved.port)),
    { reachable: false, status: 302, problem: 'redirect' },
  );
});

test('private addresses, other ports, http and bad URLs are refused without a connection', async () => {
  let connected = false;
  const request = () => {
    connected = true;
    throw new Error('never');
  };
  for (const [url, address] of [
    ['https://books.example.com/', '10.0.0.5'],
    ['https://books.example.com/', '169.254.169.254'],
    ['https://127.0.0.1/', '127.0.0.1'],
    ['https://books.example.com:8443/', '93.184.216.34'],
    ['http://books.example.com/', '93.184.216.34'],
    ['not a url', '93.184.216.34'],
  ]) {
    const result = await checkReachable(url, {
      lookup: lookupTo(address),
      request,
    });
    assert.equal(result.reachable, false, url);
    assert.equal(result.problem, 'refused_address', url);
  }
  assert.equal(connected, false);
});

test('a resolver that never answers is a timeout', async () => {
  const result = await checkReachable('https://books.example.com/', {
    lookup: () => new Promise(() => undefined),
    timeoutMs: 50,
  });
  assert.deepEqual(result, {
    reachable: false,
    status: null,
    problem: 'timeout',
  });
});
