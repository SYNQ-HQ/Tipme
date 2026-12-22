import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { SIGN_IN_CHECK_ACTION } from '@tipme/contracts';
import { verifyTurnstile } from '../dist/auth/sign-in-check.js';

// Cloudflare Turnstile's siteverify answers (owner, 22 Dec 2026), from a pretend server. The answers'
// shapes and error codes are the ones in Cloudflare's docs, read on 22 Dec 2026.

const SECRET = 'pretend-secret-key-never-logged';
let server;
let url;
let asked = [];
let answers = [];
before(async () => {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      asked.push({ headers: request.headers, body: JSON.parse(body) });
      const next = answers.shift();
      if (next === 'hang') return;
      if (next === 'drop') return void request.socket.destroy();
      response.writeHead(next.status ?? 200, {
        'content-type': 'application/json',
      });
      response.end(
        typeof next.body === 'string' ? next.body : JSON.stringify(next.body),
      );
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}/siteverify`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  asked = [];
  answers = [];
});

const good = {
  success: true,
  hostname: 'usetipme.xyz',
  action: SIGN_IN_CHECK_ACTION,
  'error-codes': [],
};
const refusedWith = (...codes) => ({ success: false, 'error-codes': codes });
const verify = (token, next, extra = {}) => {
  answers = next.map((n) => (typeof n === 'string' ? n : { body: n, ...n }));
  return verifyTurnstile({
    url,
    secret: SECRET,
    token,
    hostname: 'usetipme.xyz',
    timeoutMs: 200,
    ...extra,
  });
};

test('a good token passes: right hostname, right action, asked once', async () => {
  assert.deepEqual(await verify('token-1', [good]), { result: 'passed' });
  assert.equal(asked.length, 1);
  const { secret, response, idempotency_key: key, ...rest } = asked[0].body;
  assert.equal(secret, SECRET);
  assert.equal(response, 'token-1');
  assert.match(key, /^[0-9a-f-]{36}$/);
  // The visitor's address is not sent: Cloudflare doesn't need it from us.
  assert.deepEqual(rest, {});
});

test('used, expired, invalid and malformed tokens are refused, and never retried', async () => {
  for (const code of [
    'timeout-or-duplicate',
    'invalid-input-response',
    'missing-input-response',
    'bad-request',
    'something-new',
  ]) {
    asked = [];
    assert.deepEqual(await verify('t', [refusedWith(code)]), {
      result: 'refused',
      reason: 'token',
      codes: [code],
    });
    assert.equal(asked.length, 1, code);
  }
  // Cloudflare may answer a refusal with a 400.
  assert.equal(
    (
      await verify('t', [
        { status: 400, body: refusedWith('invalid-input-response') },
      ])
    ).result,
    'refused',
  );
});

test('a token made on another site, or for another action, is refused', async () => {
  assert.deepEqual(await verify('t', [{ ...good, hostname: 'evil.example' }]), {
    result: 'refused',
    reason: 'hostname',
    codes: [],
  });
  // Subdomains are other sites here.
  assert.equal(
    (await verify('t', [{ ...good, hostname: 'x.usetipme.xyz' }])).reason,
    'hostname',
  );
  assert.deepEqual(await verify('t', [{ ...good, action: 'contact' }]), {
    result: 'refused',
    reason: 'action',
    codes: [],
  });
  const { action: _none, ...noAction } = good;
  assert.equal((await verify('t', [noAction])).reason, 'action');
});

test('no token is refused while Cloudflare answers', async () => {
  assert.deepEqual(
    await verify(undefined, [refusedWith('invalid-input-response')]),
    { result: 'refused', reason: 'missing', codes: [] },
  );
  // Even an answer that says yes: nothing was sent to pass.
  assert.equal((await verify(undefined, [good])).reason, 'missing');
});

test('Cloudflare unreachable: said so after one more try with the same key, token or not', async () => {
  const bad = { status: 503, body: 'upstream' };
  for (const token of ['t', undefined])
    for (const next of [
      ['drop', 'drop'],
      ['hang', 'hang'],
      [bad, bad],
      [refusedWith('internal-error'), refusedWith('internal-error')],
      ['drop', { status: 200, body: '<html>' }],
      ['drop', { status: 200, body: '{"hello":1}' }],
    ]) {
      asked = [];
      assert.deepEqual(await verify(token, next), { result: 'unreachable' });
      assert.equal(asked.length, 2);
      assert.equal(
        asked[0].body.idempotency_key,
        asked[1].body.idempotency_key,
      );
    }
  // The second try can still pass.
  assert.deepEqual(await verify('t', ['drop', good]), { result: 'passed' });
});

test('our own wrong secret is told apart from a bad token', async () => {
  for (const code of ['invalid-input-secret', 'missing-input-secret'])
    for (const token of ['t', undefined])
      assert.deepEqual(await verify(token, [refusedWith(code)]), {
        result: 'misconfigured',
      });
});

test('only codes shaped like Cloudflare’s come back for the log', async () => {
  const { codes } = await verify('t', [
    refusedWith('invalid-input-response', SECRET.toUpperCase(), 'a b', 7),
  ]);
  assert.deepEqual(codes, ['invalid-input-response']);
});
