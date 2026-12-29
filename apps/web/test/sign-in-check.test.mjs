import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSiteKeyReader,
  isSignInCheckPage,
  siteKeyOf,
} from '../src/lib/sign-in-check/site-key.ts';
import {
  causeOf,
  createSignInCheck,
  loadTurnstile,
  mayReload,
} from '../src/lib/sign-in-check/turnstile.ts';

// The bot check on sign-in codes (Cloudflare Turnstile; owner, 22 Dec 2026), the web's half.

test('the site key is on only as a non-empty string', () => {
  assert.equal(siteKeyOf({ signInCheckSiteKey: 'key' }), 'key');
  for (const release of [
    { signInCheckSiteKey: null },
    { signInCheckSiteKey: '' },
    { signInCheckSiteKey: true },
    {},
    null,
    'key',
  ])
    assert.equal(siteKeyOf(release), null);
});

test('exactly the pages with an email-code form are checked', () => {
  for (const path of [
    '/sign-in',
    '/sign-up',
    '/sign-up/claim',
    '/account/reset',
  ])
    assert.ok(isSignInCheckPage(path), path);
  for (const path of ['/', '/@ada', '/recover', '/sign-in/x', '/dashboard'])
    assert.ok(!isSignInCheckPage(path), path);
});

test('the key is kept 15 seconds, and a failed read keeps the last one', async () => {
  let now = 0;
  let reads = 0;
  let answer = async () => ({ signInCheckSiteKey: 'key' });
  const read = createSiteKeyReader({
    read: () => (reads++, answer()),
    now: () => now,
  });
  assert.deepEqual(await Promise.all([read(), read()]), ['key', 'key']);
  assert.equal(reads, 1);
  now = 14_999;
  await read();
  assert.equal(reads, 1);
  now = 15_000;
  answer = async () => {
    throw new Error('down');
  };
  assert.equal(await read(), 'key');
  now += 5_000;
  answer = async () => ({ signInCheckSiteKey: null });
  assert.equal(await read(), null);
  assert.equal(reads, 3);
});

/** A pretend `window.turnstile`: remembers each widget and lets the test call its callbacks. */
function pretend(extra = {}) {
  const widgets = [];
  const removed = [];
  const interactive = [];
  const waiting = [];
  const api = {
    render(host, options) {
      widgets.push({ host, options });
      return `w${widgets.length}`;
    },
    remove: (id) => removed.push(id),
  };
  const check = createSignInCheck({
    siteKey: 'key',
    host: 'host',
    load: async () => api,
    onInteractive: (on) => interactive.push(on),
    onWaiting: (on) => waiting.push(on),
    // Far past any test: only the ones about time say how long, on `clock`.
    timeoutMs: 60_000,
    waitingMs: 30_000,
    ...extra,
  });
  return { check, widgets, removed, interactive, waiting };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A clock the test moves by hand, so a busy computer can't make a wait longer than it says. */
function clock(t) {
  let at = 0;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => at);
  return async (ms) => {
    at += ms;
    t.mock.timers.tick(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
}

test('each press gets a new token from a new widget, shown only if Cloudflare needs it', async () => {
  const { check, widgets, removed, interactive } = pretend();
  for (const n of [1, 2]) {
    const asked = check.getToken();
    await tick();
    assert.equal(widgets.length, n);
    const { host, options } = widgets[n - 1];
    assert.equal(host, 'host');
    assert.equal(options.sitekey, 'key');
    assert.equal(options.action, 'sign-in-code');
    assert.equal(options.appearance, 'interaction-only');
    assert.equal(options['response-field'], false);
    options.callback(`token-${n}`);
    assert.deepEqual(await asked, { token: `token-${n}` });
    await tick();
    assert.equal(removed.length, n);
  }
  assert.ok(!interactive.includes(true));
});

test('a visible step is announced to the page and has no time limit of ours', async (t) => {
  const pass = clock(t);
  const { check, widgets, interactive } = pretend({ timeoutMs: 40 });
  const asked = check.getToken();
  await pass(0);
  widgets[0].options['before-interactive-callback']();
  assert.deepEqual(interactive, [true]);
  await pass(80);
  widgets[0].options.callback('slow');
  assert.deepEqual(await asked, { token: 'slow' });
  assert.equal(interactive.at(-1), false);
});

test('cancelled by the person: no token, and the card goes', async () => {
  const { check, widgets, interactive } = pretend();
  const asked = check.getToken();
  await tick();
  widgets[0].options['before-interactive-callback']();
  check.cancel();
  assert.equal(await asked, 'cancelled');
  assert.equal(interactive.at(-1), false);
});

test('no token: why is told, so the words can match the cause', async () => {
  assert.deepEqual(await pretend({ load: async () => null }).check.getToken(), {
    why: 'blocked',
  });
  assert.deepEqual(
    await pretend({
      load: () => new Promise(() => {}),
      timeoutMs: 40,
    }).check.getToken(),
    { why: 'slow' },
    'a script that never answers',
  );
  assert.deepEqual(
    await pretend({
      load: async () => ({
        render() {
          throw new Error('bad site key');
        },
        remove() {},
      }),
    }).check.getToken(),
    { why: 'our-side' },
  );
  for (const [name, given, why] of [
    ['error-callback', '300030', 'failed'],
    ['error-callback', '200100', 'clock'],
    ['timeout-callback', undefined, 'unfinished'],
    ['unsupported-callback', undefined, 'unsupported'],
  ]) {
    const { check, widgets } = pretend();
    const asked = check.getToken();
    await tick();
    widgets[0].options[name](given);
    assert.deepEqual(await asked, { why }, name);
  }
  assert.deepEqual(
    await pretend({ timeoutMs: 40 }).check.getToken(),
    { why: 'slow' },
    'a widget that never ends',
  );
});

test('Cloudflare’s documented error codes, by what the person can do', () => {
  for (const [code, why] of [
    ['200500', 'blocked'],
    ['200100', 'clock'],
    ['110600', 'slow'],
    ['110620', 'unfinished'],
    ['110100', 'our-side'],
    ['110110', 'our-side'],
    ['110200', 'our-side'],
    ['400020', 'our-side'],
    ['400021', 'our-side'],
    ['400070', 'our-side'],
    ['300010', 'failed'],
    ['600010', 'failed'],
    [600010, 'failed'],
    ['999999', 'failed'],
    [undefined, 'failed'],
  ])
    assert.equal(causeOf(code), why, String(code));
});

test('a slow check says so while it waits, once, and stops saying it when it ends', async (t) => {
  const pass = clock(t);
  const short = { timeoutMs: 40, waitingMs: 20 };
  const { check, widgets, waiting } = pretend(short);
  const asked = check.getToken();
  await pass(19);
  assert.deepEqual(waiting, []);
  await pass(1);
  assert.deepEqual(waiting, [true]);
  await pass(10);
  assert.deepEqual(waiting, [true]);
  widgets[0].options.callback('late');
  await asked;
  assert.deepEqual(waiting, [true, false]);
  // Not while the person has a step to do: the card says enough.
  const step = pretend(short);
  void step.check.getToken();
  await pass(0);
  step.widgets[0].options['before-interactive-callback']();
  await pass(30);
  assert.deepEqual(step.waiting, []);
  step.check.cancel();
});

test('the limit is one total: the person’s own step doesn’t count, and doesn’t start it again', async (t) => {
  const pass = clock(t);
  const { check, widgets } = pretend({ timeoutMs: 100, waitingMs: 1000 });
  let ended = null;
  void check.getToken().then((outcome) => (ended = outcome));
  await pass(70);
  const { options } = widgets[0];
  options['before-interactive-callback']();
  await pass(120);
  options['after-interactive-callback']();
  await pass(29);
  assert.equal(ended, null, '30 ms were left');
  await pass(1);
  assert.deepEqual(ended, { why: 'slow' });
});

test('45 seconds unless told otherwise', () => {
  const kept = globalThis.setTimeout;
  const waits = [];
  globalThis.setTimeout = (_run, ms) => (waits.push(ms), 0);
  try {
    void createSignInCheck({
      siteKey: 'key',
      host: 'host',
      load: () => new Promise(() => {}),
      onInteractive() {},
      onWaiting() {},
    }).getToken();
  } finally {
    globalThis.setTimeout = kept;
  }
  assert.ok(waits.includes(45_000), waits.join());
});

test('the script is downloaded once while it is on its way, however often it is asked for', async () => {
  const scripts = [];
  globalThis.window = {};
  globalThis.document = {
    createElement: () => ({ remove() {} }),
    head: { append: (script) => scripts.push(script) },
  };
  try {
    const first = loadTurnstile();
    const second = loadTurnstile();
    assert.equal(scripts.length, 1);
    globalThis.window.turnstile = { render() {}, remove() {} };
    scripts[0].onload();
    assert.equal(await first, globalThis.window.turnstile);
    assert.equal(await second, globalThis.window.turnstile);
    await loadTurnstile();
    assert.equal(scripts.length, 1);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

test('a page opened under another page’s policy reloads once, never in a loop', () => {
  const kept = new Map();
  const storage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, v),
  };
  assert.equal(mayReload(storage, 1_000_000), true);
  assert.equal(mayReload(storage, 1_000_500), false);
  assert.equal(mayReload(storage, 1_061_000), true);
  // Storage blocked: nothing could stop a loop, so no reload.
  const blocked = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {},
  };
  assert.equal(mayReload(blocked, 1), false);
});
