import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { handleIssueAlerts } from '../dist/handlers/issue-alerts.js';

const HOOK = 'https://hooks.example.test/services/T0/B0/very-secret-token';
const MINUTE = 60_000;

/** The Redis commands the handler uses, with expiry on a clock the test moves. */
function fakeRedis(clock) {
  const values = new Map();
  const live = (key) => {
    const at = values.get(key);
    return at !== undefined && at > clock.now ? '1' : null;
  };
  return {
    async mget(...keys) {
      return keys.map(live);
    },
    async set(key, _value, _px, ms) {
      values.set(key, clock.now + ms);
      return 'OK';
    },
  };
}

function setup({ refuse = () => false } = {}) {
  const clock = { now: Date.parse('2026-12-28T09:00:00Z') };
  const s = { clock, issues: [], sent: [], logged: [], asked: [] };
  const redis = fakeRedis(clock);
  s.open = (kind, n = 1) => {
    const made = Array.from({ length: n }, () => ({ id: randomUUID(), kind }));
    s.issues.push(...made);
    return made;
  };
  s.run = (overrides = {}) =>
    handleIssueAlerts({
      db: null,
      redis,
      keyPrefix: 'tipme',
      url: HOOK,
      webOrigin: 'https://www.usetipme.example',
      now: new Date(clock.now),
      log: (entry) => s.logged.push(entry),
      list: async (_db, input) => {
        s.asked.push(input);
        return s.issues;
      },
      fetchImpl: async (_url, init) => {
        const { text } = JSON.parse(init.body);
        if (refuse(text)) return new Response('no', { status: 500 });
        s.sent.push(text);
        return new Response('ok');
      },
      ...overrides,
    });
  return s;
}

test('a new money issue is one line: its kind in words, and its link in Ops', async () => {
  const s = setup();
  const [issue] = s.open('payout_failed');
  assert.deepEqual(await s.run(), { posted: 1, issues: 1 });
  assert.deepEqual(s.sent, [
    `Money issue in Ops: Withdrawal failed. https://www.usetipme.example/ops/issues/${issue.id}`,
  ]);
});

test('each issue is told once, however often the job runs', async () => {
  const s = setup();
  s.open('payout_failed');
  await s.run();
  for (let i = 0; i < 30; i += 1) {
    s.clock.now += MINUTE;
    await s.run();
  }
  assert.equal(s.sent.length, 1);
});

test('a flood of one kind is one message, and the next one waits 10 minutes', async () => {
  const s = setup();
  s.open('payment_unresolved', 40);
  await s.run();
  assert.deepEqual(s.sent, [
    '40 new money issues in Ops: Payment unknown to the provider. https://www.usetipme.example/ops/issues',
  ]);
  // One more every minute: they are gathered, not dropped.
  for (let i = 0; i < 9; i += 1) {
    s.clock.now += MINUTE;
    s.open('payment_unresolved');
    await s.run();
  }
  assert.equal(s.sent.length, 1);
  s.clock.now += MINUTE;
  await s.run();
  assert.equal(s.sent.length, 2);
  assert.match(s.sent[1], /^9 new money issues in Ops/);
});

test('another kind does not wait behind a flood', async () => {
  const s = setup();
  s.open('payment_unresolved', 40);
  await s.run();
  s.clock.now += MINUTE;
  s.open('payout_conflict');
  await s.run();
  assert.equal(s.sent.length, 2);
  assert.match(s.sent[1], /Withdrawal conflict/);
});

test('a refused message is tried again, does not stop the others, and never logs the address', async () => {
  let down = true;
  const s = setup({ refuse: (text) => down && /Withdrawal failed/.test(text) });
  s.open('payout_failed');
  s.open('payout_conflict');
  assert.deepEqual(await s.run(), { posted: 1, issues: 1 });
  assert.match(s.sent[0], /Withdrawal conflict/);
  assert.equal(s.logged[0].event, 'issue_alerts.not_posted');
  assert.doesNotMatch(JSON.stringify(s.logged), /very-secret-token/);
  down = false;
  s.clock.now += MINUTE;
  await s.run();
  assert.equal(s.sent.length, 2);
  assert.match(s.sent[1], /Withdrawal failed/);
});

test('with no alert address nothing is asked and nothing counts as told', async () => {
  const s = setup();
  s.open('payout_failed');
  assert.deepEqual(await s.run({ url: undefined }), { posted: 0, issues: 0 });
  assert.equal(s.asked.length, 0);
  await s.run();
  assert.equal(s.sent.length, 1);
});
