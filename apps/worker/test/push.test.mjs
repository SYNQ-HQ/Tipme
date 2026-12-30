import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http2';
import { test } from 'node:test';
import { createApnsSender } from '../dist/push/apns.js';
import { createFcmSender } from '../dist/push/fcm.js';
import { phoneSenders } from '../dist/push/settings.js';

// Phone notifications (ADR-0020), against stand-ins for Apple and Google on this machine. The keys are made
// up here for each run.
const apple = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (key) => key.export({ type: 'pkcs8', format: 'pem' });
const part = (jwt, n) =>
  JSON.parse(Buffer.from(jwt.split('.')[n], 'base64url').toString());

const ALERT = {
  id: '0197f000-0000-7000-8000-000000000001',
  platform: 'ios',
  token: 'phone-one',
  kind: 'tips',
  title: 'You got a tip',
  body: 'Open TipMe to see it.',
  href: '/dashboard/tips/1',
};

/** A stand-in for one of Apple's two addresses. `answers`: by token, `[status, reason]`. */
async function appleServer(t, answers = {}) {
  const asked = [];
  const sessions = new Set();
  const server = createServer();
  server.on('session', (session) => {
    sessions.add(session);
    session.on('close', () => sessions.delete(session));
  });
  server.on('stream', (stream, headers) => {
    let body = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => (body += chunk));
    stream.on('end', () => {
      asked.push({ headers, body: JSON.parse(body) });
      const answer = answers[headers[':path'].split('/').at(-1)] ?? [200];
      if (answer === 'silence') return;
      stream.respond({ ':status': answer[0] });
      stream.end(answer[1] ? JSON.stringify({ reason: answer[1] }) : '');
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => {
    for (const session of sessions) session.destroy();
    server.close();
  });
  return {
    asked,
    sessions,
    answers,
    url: `http://127.0.0.1:${server.address().port}`,
  };
}

async function apns(t, live = {}, trial = {}, over = {}) {
  const production = await appleServer(t, live);
  const sandbox = await appleServer(t, trial);
  const sender = createApnsSender({
    teamId: 'TEAM',
    keyId: 'KEY',
    privateKey: pem(apple.privateKey),
    topic: 'xyz.usetipme.app',
    origins: [production.url, sandbox.url],
    timeoutMs: 300,
    ...over,
  });
  t.after(() => sender.close());
  return { production, sandbox, sender };
}

test('Apple: the words, where a tap goes, and one connection for them all', async (t) => {
  const { production, sandbox, sender } = await apns(t);
  assert.equal(await sender.send(ALERT), 'sent');
  assert.equal(await sender.send({ ...ALERT, token: 'phone-two' }), 'sent');
  assert.equal(production.sessions.size, 1);
  assert.equal(sandbox.asked.length, 0);
  const [{ headers, body }] = production.asked;
  assert.equal(headers[':method'], 'POST');
  assert.equal(headers[':path'], '/3/device/phone-one');
  assert.equal(headers['apns-topic'], 'xyz.usetipme.app');
  assert.equal(headers['apns-push-type'], 'alert');
  assert.equal(headers['apns-id'], ALERT.id);
  assert.equal(headers['apns-collapse-id'], ALERT.id);
  assert.ok(Number(headers['apns-expiration']) > Date.now() / 1000);
  assert.deepEqual(body, {
    aps: {
      alert: { title: 'You got a tip', body: 'Open TipMe to see it.' },
      sound: 'default',
      'thread-id': 'tips',
    },
    body: { kind: 'tips', href: '/dashboard/tips/1' },
  });
});

test('Apple: signed by TipMe’s key, and the same signature is used for a while', async (t) => {
  let now = 1_800_000_000_000;
  const { production, sender } = await apns(
    t,
    {},
    {},
    { now: () => new Date(now) },
  );
  await sender.send(ALERT);
  now += 30 * 60_000;
  await sender.send(ALERT);
  now += 20 * 60_000;
  await sender.send(ALERT);
  const [first, second, third] = production.asked.map(({ headers }) =>
    headers.authorization.replace('bearer ', ''),
  );
  assert.deepEqual(part(first, 0), { alg: 'ES256', kid: 'KEY' });
  assert.deepEqual(part(first, 1), { iss: 'TEAM', iat: 1_800_000_000 });
  const [head, claims, signature] = first.split('.');
  assert.ok(
    createVerify('sha256')
      .update(`${head}.${claims}`)
      .verify(
        { key: apple.publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      ),
  );
  // Apple refuses one made anew too often, and one over an hour old.
  assert.equal(second, first);
  assert.notEqual(third, first);
});

test('Apple: a phone running a test build is found at the test address', async (t) => {
  const { sandbox, sender } = await apns(t, {
    'phone-one': [400, 'BadDeviceToken'],
  });
  assert.equal(await sender.send(ALERT), 'sent');
  assert.equal(sandbox.asked.length, 1);
});

test('Apple: what each refusal means', async (t) => {
  const { sender } = await apns(
    t,
    {
      uninstalled: [410, 'Unregistered'],
      nobody: [400, 'BadDeviceToken'],
      another: [400, 'DeviceTokenNotForTopic'],
      busy: [429, 'TooManyRequests'],
      down: [503, 'ServiceUnavailable'],
      key: [403, 'InvalidProviderToken'],
      long: [413, 'PayloadTooLarge'],
      quiet: 'silence',
    },
    { nobody: [400, 'BadDeviceToken'] },
  );
  const says = (token) => sender.send({ ...ALERT, token });
  assert.equal(await says('uninstalled'), 'gone');
  assert.equal(await says('nobody'), 'gone');
  assert.equal(await says('another'), 'gone');
  assert.equal(await says('busy'), 'retry');
  assert.equal(await says('down'), 'retry');
  // TipMe's key is wrong: that says nothing about the phone, which is kept.
  assert.equal(await says('key'), 'retry');
  assert.equal(await says('long'), 'refused');
  assert.equal(await says('quiet'), 'retry');
});

test('Apple: after the connection is lost, the next one makes its own', async (t) => {
  const { production, sender } = await apns(t);
  await sender.send(ALERT);
  for (const session of production.sessions) session.destroy();
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(await sender.send(ALERT), 'sent');
});

test('Apple: nobody there is no answer', async (t) => {
  const { sender } = await apns(
    t,
    {},
    {},
    {
      origins: ['http://127.0.0.1:1', 'http://127.0.0.1:1'],
    },
  );
  assert.equal(await sender.send(ALERT), 'retry');
});

function googleServer(answers = {}) {
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push({ url: String(url), init });
    if (String(url) === 'https://oauth2.googleapis.com/token')
      return Response.json({ access_token: 'let-in', expires_in: 3600 });
    const { message } = JSON.parse(init.body);
    const [status, errorCode] = answers[message.token] ?? [200];
    if (status === 0) throw new TypeError('no route');
    return Response.json(
      status === 200
        ? { name: 'projects/tipme/messages/1' }
        : {
            error: {
              code: status,
              details: errorCode
                ? [
                    {
                      '@type':
                        'type.googleapis.com/google.firebase.fcm.v1.FcmError',
                      errorCode,
                    },
                  ]
                : [],
            },
          },
      { status },
    );
  };
  return { asked, fetchImpl };
}
const fcm = (fetchImpl) =>
  createFcmSender({
    projectId: 'tipme',
    clientEmail: 'push@tipme.example',
    privateKey: pem(google.privateKey),
    fetchImpl,
  });

test('Google: signs in once, then sends the words and where a tap goes', async () => {
  const { asked, fetchImpl } = googleServer();
  const sender = fcm(fetchImpl);
  const alert = { ...ALERT, platform: 'android' };
  assert.equal(await sender.send(alert), 'sent');
  assert.equal(await sender.send(alert), 'sent');
  assert.deepEqual(
    asked.map(({ url }) => url),
    [
      'https://oauth2.googleapis.com/token',
      'https://fcm.googleapis.com/v1/projects/tipme/messages:send',
      'https://fcm.googleapis.com/v1/projects/tipme/messages:send',
    ],
  );
  const claims = part(
    new URLSearchParams(asked[0].init.body).get('assertion'),
    1,
  );
  assert.equal(
    claims.scope,
    'https://www.googleapis.com/auth/firebase.messaging',
  );
  assert.equal(claims.iss, 'push@tipme.example');
  assert.equal(asked[1].init.headers.authorization, 'Bearer let-in');
  assert.deepEqual(JSON.parse(asked[1].init.body).message, {
    token: 'phone-one',
    notification: { title: 'You got a tip', body: 'Open TipMe to see it.' },
    data: { kind: 'tips', href: '/dashboard/tips/1' },
    android: {
      priority: 'HIGH',
      ttl: '86400s',
      notification: { channel_id: 'tips', tag: ALERT.id },
    },
  });
});

test('Google: what each refusal means', async () => {
  const { fetchImpl } = googleServer({
    uninstalled: [404, 'UNREGISTERED'],
    another: [403, 'SENDER_ID_MISMATCH'],
    busy: [429, 'QUOTA_EXCEEDED'],
    down: [503, 'UNAVAILABLE'],
    key: [401],
    forbidden: [403],
    wrong: [400, 'INVALID_ARGUMENT'],
    lost: [0],
  });
  const sender = fcm(fetchImpl);
  const says = (token) => sender.send({ ...ALERT, platform: 'android', token });
  assert.equal(await says('uninstalled'), 'gone');
  assert.equal(await says('another'), 'gone');
  assert.equal(await says('busy'), 'retry');
  assert.equal(await says('down'), 'retry');
  assert.equal(await says('key'), 'retry');
  assert.equal(await says('forbidden'), 'retry');
  assert.equal(await says('wrong'), 'refused');
  await assert.rejects(says('lost'), { name: 'StoreUnavailableError' });
});

const encoded = (text) => Buffer.from(text).toString('base64');
const KEYS = {
  APPLE_PUSH_TEAM_ID: 'TEAM',
  APPLE_PUSH_KEY_ID: 'KEY',
  APPLE_PUSH_PRIVATE_KEY: encoded(pem(apple.privateKey)),
  GOOGLE_PUSH_SERVICE_ACCOUNT: encoded(
    JSON.stringify({
      project_id: 'tipme',
      client_email: 'push@tipme.example',
      private_key: pem(google.privateKey),
    }),
  ),
};

test('settings: a sender for each company whose key is there, and none without', () => {
  assert.deepEqual(phoneSenders({}), { ios: null, android: null });
  const { ios, android } = phoneSenders(KEYS);
  assert.ok(ios && android);
  ios.close();
});

test('settings: names what is missing or unusable, never its value', () => {
  const { APPLE_PUSH_KEY_ID: _, ...missing } = KEYS;
  assert.throws(
    () => phoneSenders(missing),
    /^Error: APPLE_PUSH_KEY_ID is needed/,
  );
  for (const name of ['APPLE_PUSH_PRIVATE_KEY', 'GOOGLE_PUSH_SERVICE_ACCOUNT'])
    assert.throws(
      () => phoneSenders({ ...KEYS, [name]: encoded('made-up') }),
      (error) =>
        error.message.startsWith(name) && !error.message.includes('made-up'),
    );
});
