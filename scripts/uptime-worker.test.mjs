import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CLOCK_LIMIT_MS,
  READY_URL,
  SITES,
  tick,
  WORKERS_URL,
} from '../deploy/uptime/check.mjs';

const START = Date.parse('2026-12-22T09:00:00Z');
const MINUTE = 60_000;

/** A pretend outside world: which sites are down, how far off the server clock is, what was sent. */
function world() {
  const w = {
    now: START,
    down: new Set(),
    /** What /health/ready and /health/payments answer: a status, and the workers' `stale`. */
    ready: 200,
    workers: 200,
    stale: false,
    /** `queueMemoryHigh`; undefined is an App API too old to say. */
    memoryHigh: undefined,
    asked: [],
    clockOffMs: 0,
    slackDown: false,
    greetings: [],
    slack: [],
    dispatches: [],
    state: undefined,
  };
  const fetchImpl = async (url, init = {}) => {
    if (url === 'https://slack.example/hook') {
      if (w.slackDown) return new Response('no', { status: 500 });
      const { text } = JSON.parse(init.body);
      (/outside check is on/.test(text) ? w.greetings : w.slack).push(text);
      return new Response('ok');
    }
    if (url.startsWith('https://api.github.com/')) {
      w.dispatches.push({ url, init });
      return new Response(null, { status: 204 });
    }
    w.asked.push(url);
    if (url === READY_URL) {
      const status = typeof w.ready === 'function' ? w.ready() : w.ready;
      if (!status) throw new Error('The operation timed out');
      return Response.json(
        { status: status === 200 ? 'ready' : 'unavailable' },
        { status },
      );
    }
    if (url === WORKERS_URL) {
      if (!w.workers) throw new Error('The operation timed out');
      return w.workers === 200
        ? Response.json({
            data: { stale: w.stale, queueMemoryHigh: w.memoryHigh },
          })
        : new Response('no', { status: w.workers });
    }
    const site = SITES.find((s) => s.url === url);
    assert.ok(site, `unexpected address ${url}`);
    if (w.down.has(site.id)) throw new Error('connect ECONNREFUSED');
    return new Response('ok', {
      headers: { date: new Date(w.now + w.clockOffMs).toUTCString() },
    });
  };
  const env = {
    SLACK_WEBHOOK_URL: 'https://slack.example/hook',
    STATUS_DISPATCH_TOKEN: 'pretend-token',
  };
  w.run = async (overrides = {}) => {
    w.state = await tick({
      state: w.state,
      now: w.now,
      env: { ...env, ...overrides },
      fetchImpl,
      wait: async () => {},
    });
    w.now += MINUTE;
  };
  return w;
}

test('it checks the four services on the status page', () => {
  assert.deepEqual(
    SITES.map((s) => s.url),
    [
      'https://www.usetipme.xyz',
      'https://api.usetipme.xyz/health',
      'https://open.usetipme.xyz/health',
      'https://docs.usetipme.xyz',
    ],
  );
});

test('all up: no alert, and the status page is refreshed every 5 minutes', async () => {
  const w = world();
  for (let i = 0; i < 10; i += 1) await w.run();
  assert.deepEqual(w.slack, []);
  assert.equal(w.dispatches.length, 2);
  assert.match(
    w.dispatches[0].url,
    /SYNQ-HQ\/status\/actions\/workflows\/uptime\.yml\/dispatches$/,
  );
  assert.deepEqual(JSON.parse(w.dispatches[0].init.body), { ref: 'master' });
});

test('it says once that it is on, as soon as it has a Slack link', async () => {
  const w = world();
  await w.run({ SLACK_WEBHOOK_URL: undefined });
  assert.equal(w.greetings.length, 0);
  await w.run();
  await w.run();
  assert.equal(w.greetings.length, 1);
  for (const site of SITES) assert.ok(w.greetings[0].includes(site.name));
});

test('one failed minute is not an alert', async () => {
  const w = world();
  await w.run();
  w.down.add('website');
  await w.run();
  w.down.clear();
  await w.run();
  await w.run();
  assert.deepEqual(w.slack, []);
});

test('two failed minutes alert once, and recovery says how long it was down', async () => {
  const w = world();
  await w.run();
  w.down.add('app-api');
  for (let i = 0; i < 6; i += 1) await w.run();
  assert.equal(w.slack.length, 1);
  assert.match(w.slack[0], /App API is down/);
  w.down.clear();
  await w.run();
  assert.equal(w.slack.length, 2);
  assert.match(w.slack[1], /App API is back.*6 minutes/);
});

test('everything down together is one message', async () => {
  const w = world();
  for (const site of SITES) w.down.add(site.id);
  await w.run();
  await w.run();
  assert.equal(w.slack.length, 1);
  for (const site of SITES) assert.ok(w.slack[0].includes(site.name));
});

test('going down and coming back refresh the status page at once', async () => {
  const w = world();
  await w.run(); // 09:00 refresh
  w.down.add('website');
  await w.run();
  await w.run(); // 09:02, confirmed down
  assert.equal(w.dispatches.length, 2);
  w.down.clear();
  await w.run(); // 09:03, back
  assert.equal(w.dispatches.length, 3);
});

test('an alert Slack refused is tried again the next minute', async () => {
  const w = world();
  w.down.add('website');
  w.slackDown = true;
  await w.run();
  await w.run();
  assert.equal(w.slack.length, 0);
  w.slackDown = false;
  await w.run();
  assert.equal(w.slack.length, 1);
  await w.run();
  assert.equal(w.slack.length, 1);
});

test('a server clock that is off alerts once, then says when it is right', async () => {
  const w = world();
  w.clockOffMs = -25 * MINUTE; // 21 Dec 2026: staff authenticator codes stopped working
  for (let i = 0; i < 4; i += 1) await w.run();
  assert.equal(w.slack.length, 1);
  assert.match(w.slack[0], /clock is 25 minutes slow/);
  w.clockOffMs = 0;
  await w.run();
  assert.equal(w.slack.length, 2);
  assert.match(w.slack[1], /clock is right again/);
  assert.ok(CLOCK_LIMIT_MS <= MINUTE);
});

test('without a status token it still alerts and never calls GitHub', async () => {
  const w = world();
  w.down.add('website');
  await w.run({ STATUS_DISPATCH_TOKEN: undefined });
  await w.run({ STATUS_DISPATCH_TOKEN: undefined });
  assert.equal(w.slack.length, 1);
  assert.equal(w.dispatches.length, 0);
});

test('it also asks whether the App API reaches its database and queue, and whether the workers run', async () => {
  assert.equal(READY_URL, 'https://api.usetipme.xyz/health/ready');
  assert.equal(WORKERS_URL, 'https://api.usetipme.xyz/health/payments');
  const w = world();
  await w.run();
  assert.ok(w.asked.includes(READY_URL));
  assert.ok(w.asked.includes(WORKERS_URL));
  assert.match(w.greetings[0], /database, queue and background workers/);
});

test('a database or queue out of reach for two minutes alerts once, then says it is back', async () => {
  const w = world();
  await w.run();
  w.ready = 503;
  await w.run();
  assert.deepEqual(w.slack, []);
  for (let i = 0; i < 4; i += 1) await w.run();
  assert.equal(w.slack.length, 1);
  assert.match(w.slack[0], /App API cannot reach its database or queue/);
  w.ready = 200;
  await w.run();
  assert.equal(w.slack.length, 2);
  assert.match(w.slack[1], /reaches its database and queue again.*5 minutes/);
});

test('a deploy does not alert: a copy that is stopping answers 503 for a few seconds', async () => {
  const w = world();
  await w.run();
  // The first question of each minute meets the stopping copy, the second one, 5 s later, does not.
  let asked = 0;
  w.ready = () => (asked++ % 2 === 0 ? 503 : 200);
  for (let i = 0; i < 4; i += 1) await w.run();
  // One whole bad minute, both questions, is not enough either.
  w.ready = 503;
  await w.run();
  w.ready = 200;
  await w.run();
  assert.deepEqual(w.slack, []);
});

test('one slow answer is not an alert', async () => {
  const w = world();
  await w.run();
  w.ready = 0;
  w.workers = 0;
  await w.run();
  w.ready = 200;
  w.workers = 200;
  await w.run();
  await w.run();
  assert.deepEqual(w.slack, []);
});

test('while the App API is down it says only that: its database and workers cannot be asked', async () => {
  const w = world();
  await w.run();
  w.down.add('app-api');
  w.ready = 503;
  w.workers = 503;
  for (let i = 0; i < 20; i += 1) await w.run();
  assert.equal(w.slack.length, 1);
  assert.match(w.slack[0], /App API is down/);
});

test('stopped workers alert once, then it says they are running again', async () => {
  const w = world();
  await w.run();
  w.stale = true;
  await w.run();
  assert.deepEqual(w.slack, []);
  for (let i = 0; i < 5; i += 1) await w.run();
  assert.equal(w.slack.length, 1);
  assert.match(w.slack[0], /background workers have stopped/);
  assert.match(w.slack[0], /45 minutes/);
  // An answer that can't be read is not news that they are back.
  w.workers = 500;
  await w.run();
  assert.equal(w.slack.length, 1);
  w.workers = 200;
  w.stale = false;
  await w.run();
  assert.equal(w.slack.length, 2);
  assert.match(w.slack[1], /background workers are running again/);
});

test('ten minutes with no answer about the workers is said once', async () => {
  const w = world();
  await w.run();
  w.workers = 500;
  for (let i = 0; i < 9; i += 1) await w.run();
  assert.deepEqual(w.slack, []);
  for (let i = 0; i < 5; i += 1) await w.run();
  assert.equal(w.slack.length, 1);
  assert.match(w.slack[0], /cannot tell whether the background workers/i);
  w.workers = 200;
  await w.run();
  assert.equal(w.slack.length, 2);
  assert.match(w.slack[1], /can check the background workers again/);
});

test('the state the check running today saved still works, and the new one says it is on', async () => {
  const w = world();
  w.state = {
    sites: { website: { failed: 1, downSince: START, alerted: false } },
    clock: { bad: 0, alerted: false },
    statusRefreshedAt: START,
    unsent: [],
    greeted: true,
  };
  await w.run();
  await w.run();
  assert.equal(w.greetings.length, 1);
  assert.deepEqual(w.slack, []);
});

test('a queue that is filling up speaks once after five minutes, and once when there is room', async () => {
  const w = world();
  await w.run();
  w.memoryHigh = true;
  for (let i = 0; i < 4; i += 1) await w.run();
  assert.deepEqual(w.slack, []);
  for (let i = 0; i < 4; i += 1) await w.run();
  assert.equal(w.slack.length, 1);
  assert.match(w.slack[0], /queue is over three quarters full/);
  // No answer, or an App API that does not say, changes nothing.
  w.memoryHigh = undefined;
  await w.run();
  w.workers = 0;
  await w.run();
  assert.equal(w.slack.length, 1);
  w.workers = 200;
  w.memoryHigh = false;
  await w.run();
  assert.equal(w.slack.length, 2);
  assert.match(w.slack[1], /queue has room again/);
});
