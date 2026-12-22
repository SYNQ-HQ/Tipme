import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { SIGN_IN_CHECK_ACTION } from '@tipme/contracts';
import {
  provePair,
  verifyTurnstile,
} from '../dist/auth/turnstile-siteverify.js';
import { SignInCheckStatus } from '../dist/auth/sign-in-check-status.js';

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
      ['drop', { status: 403, body: '<html>' }],
    ]) {
      asked = [];
      assert.deepEqual(await verify(token, next), {
        result: 'unreachable',
        // The last answer's status, for the log; null when none came.
        status: typeof next[1] === 'string' ? null : (next[1].status ?? 200),
      });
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

test('limited by Cloudflare (429): no answer to go on, and not asked again at once', async () => {
  for (const body of ['Too many requests', { success: false }]) {
    asked = [];
    assert.deepEqual(await verify('t', [{ status: 429, body }]), {
      result: 'unreachable',
      status: 429,
    });
    assert.equal(asked.length, 1);
  }
});

const SECRETS = new Set([SECRET, 'another-widgets-secret']);
/** Proves a pair against a siteverify that knows SECRETS; `answer` overrides what it says. */
async function prove(siteKey, secret, answer) {
  const keyServer = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const { secret: given } = JSON.parse(body);
      const said = answer?.(given) ?? {
        // As the real service: a bad secret is a 400 with the usual body.
        status: SECRETS.has(given) ? 200 : 400,
        body: refusedWith(
          SECRETS.has(given)
            ? 'invalid-input-response'
            : 'invalid-input-secret',
        ),
      };
      response.writeHead(said.status ?? 200);
      response.end(JSON.stringify(said.body));
    });
  });
  await new Promise((resolve) => keyServer.listen(0, '127.0.0.1', resolve));
  try {
    return await provePair({
      url: `http://127.0.0.1:${keyServer.address().port}/`,
      siteKey,
      secret,
      timeoutMs: 500,
    });
  } finally {
    keyServer.close();
  }
}

test('a pair is proven only when the secret works and the site key is no secret', async () => {
  assert.equal(await prove('site', SECRET), 'proven');
  assert.equal(await prove(SECRET, 'site'), 'keys_refused', 'swapped');
  assert.equal(await prove('site', 'mistyped'), 'keys_refused');
  assert.equal(
    await prove('another-widgets-secret', SECRET),
    'keys_refused',
    'another widget’s secret in the site key’s place',
  );
  // A testing secret passes even a made-up token.
  assert.equal(
    await prove('site', 'always-passes', (given) =>
      given === 'always-passes' ? { body: good } : undefined,
    ),
    'keys_refused',
  );
});

test('a pair is not proven while Cloudflare gives no clear answer about both', async () => {
  const limited = { status: 429, body: {} };
  assert.equal(await prove('site', SECRET, () => limited), 'unreachable');
  for (const unclear of ['site', SECRET])
    assert.equal(
      await prove('site', SECRET, (given) =>
        given === unclear ? limited : undefined,
      ),
      'unreachable',
      unclear,
    );
  assert.equal(
    await prove('site', SECRET, () => ({ body: refusedWith('bad-request') })),
    'unreachable',
  );
});

/** The status service over a pretend clock, switch, pair and issue store. */
function status({ on = true, pair = 'proven', keys = true } = {}) {
  const world = {
    on,
    pair,
    now: 0,
    proofs: 0,
    issue: null,
    opened: 0,
    fail: false,
  };
  class Pretend extends SignInCheckStatus {
    now() {
      return world.now;
    }
    async provePair() {
      world.proofs += 1;
      return world.pair;
    }
    async setIssue(problem) {
      if (world.fail) throw new Error('database away');
      if (problem && !world.issue) world.opened += 1;
      world.issue = problem;
    }
  }
  const service = new Pretend(
    keys
      ? { TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: SECRET }
      : { TURNSTILE_SITE_KEY: 'site' },
    { on: async () => world.on },
    {},
    { warn() {}, info() {}, error() {} },
  );
  return { world, service };
}

test('the site key is given out only once its pair is proven, and asked about once', async () => {
  const { world, service } = status();
  assert.deepEqual(await Promise.all([service.siteKey(), service.siteKey()]), [
    'site',
    'site',
  ]);
  await service.siteKey();
  assert.equal(world.proofs, 1);
  // An outage later takes nothing away: the pair was proven.
  await service.saw('unreachable');
  assert.equal(await service.siteKey(), 'site');
  // A refused secret does: the pair must be proven again, at most every 10 seconds.
  world.pair = 'keys_refused';
  world.now = 60_000;
  await service.saw('keys_refused');
  assert.equal(await service.siteKey(), null);
  assert.equal(await service.siteKey(), null);
  assert.equal(world.proofs, 2);
  world.pair = 'proven';
  world.now += 10_000;
  assert.equal(await service.siteKey(), 'site');
});

test('wrong keys: one issue however many requests see it, closed when checks work', async () => {
  const { world, service } = status();
  for (let i = 0; i < 5; i += 1) await service.saw('keys_refused');
  assert.equal(world.opened, 1);
  await service.saw('working');
  assert.equal(world.issue, null);
  await service.saw('keys_refused');
  assert.equal(world.opened, 2, 'a later fault is a new issue');
});

test('one lost answer from Cloudflare raises nothing; half a minute without one does', async () => {
  const { world, service } = status();
  await service.saw('unreachable');
  world.now = 5_000;
  await service.saw('working');
  world.now = 40_000;
  await service.saw('unreachable');
  assert.equal(world.issue, null, 'counted from the last answer');
  world.now = 70_000;
  await service.saw('unreachable');
  assert.equal(world.issue, 'unreachable');
});

test('an issue that couldn’t be written is tried again', async () => {
  const { world, service } = status();
  world.fail = true;
  await service.saw('keys_refused');
  world.fail = false;
  await service.saw('keys_refused');
  assert.equal(world.issue, 'keys_refused');
});

test('with nobody signing in, the minute’s look still finds a fault, its end, and the switch going off', async () => {
  const { world, service } = status({ pair: 'keys_refused' });
  await service.look();
  assert.equal(world.issue, 'keys_refused');
  world.pair = 'proven';
  world.now = 60_000;
  await service.look();
  assert.equal(world.issue, null);
  // Working: looked at again only every five minutes.
  const { proofs } = world;
  world.now = 120_000;
  await service.look();
  assert.equal(world.proofs, proofs);
  world.pair = 'keys_refused';
  world.now = 400_000;
  await service.look();
  assert.equal(world.issue, 'keys_refused');
  world.on = false;
  await service.look();
  assert.equal(world.issue, null);
  assert.equal(await service.seen(), null);
  const none = status({ keys: false });
  await none.service.look();
  assert.equal(none.world.issue, 'not_set_up');
  assert.equal(none.world.proofs, 0);
  assert.equal((await none.service.seen()).state, 'not_set_up');
});

test('off: nothing is raised, whatever the keys', async () => {
  const { world, service } = status({ on: false, pair: 'keys_refused' });
  assert.equal(await service.prove(), 'keys_refused');
  await service.look();
  assert.equal(world.opened, 0);
});
