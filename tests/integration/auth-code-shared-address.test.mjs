import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { WEB, browserHeaders, startStack } from './helpers.mjs';

// Sign-in codes behind one shared address (owner, 9 Dec). Nigerian mobile carriers put many people
// behind one public address (carrier-grade NAT), so a BRM's sign-up drive asks for many codes from
// one address in an hour. Code requests from one address get 60 an hour; each email still gets 3
// codes an hour, a wrong code still locks the email after 5, and verifications per address stay
// at 30 an hour. Every request here comes from 127.0.0.1: one address.

let database;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
});
after(async () => {
  await database.close();
});

/** A stack with its own rate-limit counters (a fresh prefix), ready to count. */
async function readyStack() {
  const started = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB },
  });
  const deadline = Date.now() + 10_000;
  while ((await fetch(`${started.api}/health/ready`)).status !== 200) {
    if (Date.now() > deadline) throw new Error('API never became ready');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  // A fixed one-hour window must not roll over mid-test.
  const into = Date.now() % 3_600_000;
  if (into > 3_540_000)
    await new Promise((resolve) => setTimeout(resolve, 3_600_500 - into));
  return started;
}

const call = async (api, path, body) => {
  const response = await fetch(`${api}${path}`, {
    method: 'POST',
    headers: browserHeaders(),
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, code: json?.error?.code ?? null };
};
const askCode = (api, email) => call(api, '/v1/auth/code', { email });
const verify = (api, email, code) =>
  call(api, '/v1/auth/verify', { email, code, deviceLabel: 'Integration' });
const newEmail = () => `drive-${randomUUID()}@shared-address.test`;
const codesFor = async (emails) =>
  Number(
    (
      await database.pool.query(
        `SELECT count(*) FROM email_codes WHERE email = ANY($1) AND purpose = 'sign_in'`,
        [emails],
      )
    ).rows[0].count,
  );

test('60 people on one address each get a sign-in code; the 61st request that hour is refused', async () => {
  const stack = await readyStack();
  try {
    const emails = Array.from({ length: 60 }, newEmail);
    for (const email of emails)
      assert.equal((await askCode(stack.api, email)).status, 202, email);
    assert.equal(await codesFor(emails), 60, 'every one of them got a code');
    const refused = await askCode(stack.api, newEmail());
    assert.equal(refused.status, 429);
    assert.equal(refused.code, 'RATE_LIMITED');
  } finally {
    await stack.stop();
  }
});

test('one email still gets at most 3 codes an hour, and the answer never says so', async () => {
  const stack = await readyStack();
  try {
    const email = newEmail();
    for (let n = 1; n <= 6; n++)
      assert.equal((await askCode(stack.api, email)).status, 202, `ask ${n}`);
    assert.equal(await codesFor([email]), 3);
  } finally {
    await stack.stop();
  }
});

test('5 wrong codes still lock the email', async () => {
  const stack = await readyStack();
  try {
    const email = newEmail();
    assert.equal((await askCode(stack.api, email)).status, 202);
    for (let n = 1; n <= 4; n++) {
      const wrong = await verify(stack.api, email, '000000');
      assert.equal(wrong.status, 400, `wrong ${n}`);
    }
    const fifth = await verify(stack.api, email, '000000');
    assert.equal(fifth.status, 429);
    assert.equal(fifth.code, 'SIGN_IN_LOCKED');
  } finally {
    await stack.stop();
  }
});

test('verifications from one address stay at 30 an hour', async () => {
  const stack = await readyStack();
  try {
    // Each email has no code waiting: refused as invalid, without locking anyone.
    for (let n = 1; n <= 30; n++)
      assert.equal(
        (await verify(stack.api, newEmail(), '123456')).status,
        400,
        `verify ${n}`,
      );
    const refused = await verify(stack.api, newEmail(), '123456');
    assert.equal(refused.status, 429);
    assert.equal(refused.code, 'RATE_LIMITED');
  } finally {
    await stack.stop();
  }
});
