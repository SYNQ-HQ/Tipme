import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { WEB, browserHeaders, startStack } from './helpers.mjs';

// Sign-in codes behind one shared address (owner, 9 Dec). Nigerian mobile carriers put many people
// behind one public address (carrier-grade NAT), so a BRM's sign-up drive asks for many codes from
// one address in an hour. Code requests from one address get 60 an hour; each email still gets 3
// codes an hour (since 18 Dec 2026 a fourth is 429 TOO_MANY_CODES, not a silent 202), a wrong code
// still locks the email after 5, and verifications per address stay at 30 an hour. Every request
// here comes from 127.0.0.1: one address.

let database;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
});
after(async () => {
  await database.close();
});

/** A stack with its own rate-limit counters (a fresh prefix), ready to count. */
async function readyStack(apiEnv = {}) {
  const started = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, ...apiEnv },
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

const call = async (api, path, body, from) => {
  const response = await fetch(`${api}${path}`, {
    method: 'POST',
    // `from`: the client address the edge proxy reports (stacks started with TRUST_PROXY_HOPS).
    headers: browserHeaders(undefined, from ? { 'x-forwarded-for': from } : {}),
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, code: json?.error?.code ?? null };
};
const askCode = (api, email, from) =>
  call(api, '/v1/auth/code', { email }, from);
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

test('one email still gets at most 3 codes an hour, and the rest are told so', async () => {
  const stack = await readyStack();
  try {
    const email = newEmail();
    for (let n = 1; n <= 6; n++)
      assert.deepEqual(
        await askCode(stack.api, email),
        n <= 3
          ? { status: 202, code: null }
          : { status: 429, code: 'TOO_MANY_CODES' },
        `ask ${n}`,
      );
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

test('after 60 sign-in code requests, the address still has its 10 recovery code requests', async () => {
  const stack = await readyStack();
  try {
    for (let n = 1; n <= 60; n++)
      assert.equal((await askCode(stack.api, newEmail())).status, 202);
    assert.equal((await askCode(stack.api, newEmail())).status, 429);
    const start = () =>
      call(stack.api, '/v1/auth/email-recovery/start', { email: newEmail() });
    for (let n = 1; n <= 10; n++)
      assert.equal((await start()).status, 202, `recovery ${n}`);
    const refused = await start();
    assert.equal(refused.status, 429);
    assert.equal(refused.code, 'RATE_LIMITED');
  } finally {
    await stack.stop();
  }
});

test('one Gmail inbox gets 3 sign-in codes an hour, however its address is written', async () => {
  const stack = await readyStack({ TRUST_PROXY_HOPS: '1' });
  try {
    const name = `ada${randomUUID().slice(0, 8)}`;
    const variants = [
      `${name}+one@gmail.com`,
      `${name.slice(0, 2)}.${name.slice(2)}@gmail.com`,
      `${name}@googlemail.com`,
      `${name.toUpperCase()}+two@gmail.com`,
    ];
    // From four different addresses, so no address limit is in play: the inbox's own limit
    // refuses the fourth.
    for (const [n, email] of variants.entries())
      assert.equal(
        (await askCode(stack.api, email, `198.51.100.${n + 1}`)).status,
        n < 3 ? 202 : 429,
        email,
      );
    const { rows } = await database.pool.query(
      `SELECT email FROM email_codes WHERE purpose = 'sign_in' AND email = ANY($1) ORDER BY created_at`,
      [variants.map((v) => v.toLowerCase())],
    );
    // The codes went to the addresses as typed, and only the first three were sent.
    assert.deepEqual(
      rows.map((row) => row.email),
      variants.slice(0, 3),
    );
  } finally {
    await stack.stop();
  }
});

test('an IPv6 /48 gets 10 times the address limit across all its /64s; IPv4 is unchanged', async () => {
  const stack = await readyStack({
    TRUST_PROXY_HOPS: '1',
    RATE_LIMIT_SIGN_IN_CODES_PER_HOUR: '3',
  });
  try {
    const statuses = [];
    // Eleven /64s in one /48, three requests each: 33 against a /48 allowance of 30.
    for (let net = 0; net <= 10; net++)
      for (let n = 0; n < 3; n++)
        statuses.push(
          (
            await askCode(
              stack.api,
              newEmail(),
              `2001:db8:abcd:${net.toString(16)}::${n + 1}`,
            )
          ).status,
        );
    assert.deepEqual(statuses.slice(0, 30), Array(30).fill(202));
    assert.deepEqual(statuses.slice(30), [429, 429, 429]);
    // Another /48 and an IPv4 address each keep their own allowance.
    assert.equal(
      (await askCode(stack.api, newEmail(), '2001:db8:abce::1')).status,
      202,
    );
    for (let n = 1; n <= 3; n++)
      assert.equal(
        (await askCode(stack.api, newEmail(), '203.0.113.7')).status,
        202,
      );
    assert.equal(
      (await askCode(stack.api, newEmail(), '203.0.113.7')).status,
      429,
    );
  } finally {
    await stack.stop();
  }
});

test('one /64 asking far past its limit does not use up its /48 for the neighbours', async () => {
  const stack = await readyStack({
    TRUST_PROXY_HOPS: '1',
    RATE_LIMIT_SIGN_IN_CODES_PER_HOUR: '3',
  });
  try {
    // 40 requests from one /64: 3 get codes and 37 answer 429. Only the 3 count against the /48
    // (allowance 30), so a different /64 in the same /48 still gets its codes.
    const statuses = [];
    for (let n = 0; n < 40; n++)
      statuses.push(
        (await askCode(stack.api, newEmail(), `2001:db8:feed:1::${n + 1}`))
          .status,
      );
    assert.deepEqual(statuses.slice(0, 3), [202, 202, 202]);
    assert.deepEqual(statuses.slice(3), Array(37).fill(429));
    assert.equal(
      (await askCode(stack.api, newEmail(), '2001:db8:feed:2::1')).status,
      202,
    );
  } finally {
    await stack.stop();
  }
});

test('a spike of codes to addresses with no account opens one staff issue an hour, and blocks nothing', async () => {
  const stack = await readyStack({
    TRUST_PROXY_HOPS: '1',
    RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR: '3',
  });
  try {
    const spikes = async () =>
      (
        await database.pool.query(
          `SELECT summary, severity, status FROM issues WHERE kind = 'sign_in_code_spike'`,
        )
      ).rows;
    // An address that already has an account does not count.
    const owned = newEmail();
    await database.pool.query(
      `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now())`,
      [owned],
    );
    for (let n = 1; n <= 3; n++)
      assert.equal(
        (await askCode(stack.api, owned, `198.51.100.${10 + n}`)).status,
        202,
      );
    for (let n = 1; n <= 3; n++)
      assert.equal(
        (await askCode(stack.api, newEmail(), `198.51.100.${20 + n}`)).status,
        202,
      );
    assert.equal((await spikes()).length, 0, 'at the threshold, no issue yet');
    for (let n = 1; n <= 3; n++)
      assert.equal(
        (await askCode(stack.api, newEmail(), `198.51.100.${30 + n}`)).status,
        202,
        'never blocked',
      );
    // The count runs after the answer is sent (no timing signal), so wait for the issue.
    const deadline = Date.now() + 5_000;
    while ((await spikes()).length === 0 && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
    const opened = await spikes();
    assert.equal(opened.length, 1);
    assert.equal(opened[0].status, 'open');
    assert.equal(opened[0].severity, 'account');
    // It tells staff which switch stops it (owner, 22 Dec 2026).
    assert.match(opened[0].summary, /“Bot check on sign-in codes” in Switches/);
  } finally {
    await stack.stop();
  }
});
