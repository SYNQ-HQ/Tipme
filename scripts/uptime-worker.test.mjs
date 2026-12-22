import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLOCK_LIMIT_MS, SITES, tick } from '../deploy/uptime/check.mjs';

const START = Date.parse('2026-12-22T09:00:00Z');
const MINUTE = 60_000;

/** A pretend outside world: which sites are down, how far off the server clock is, what was sent. */
function world() {
  const w = {
    now: START,
    down: new Set(),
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
