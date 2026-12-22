import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSiteKeyReader,
  isSignInCheckPage,
  siteKeyOf,
} from '../src/lib/sign-in-check/site-key.ts';
import {
  createSignInCheck,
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
    timeoutMs: 40,
    ...extra,
  });
  return { check, widgets, removed, interactive };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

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
    assert.equal(await asked, `token-${n}`);
    await tick();
    assert.equal(removed.length, n);
  }
  assert.ok(!interactive.includes(true));
});

test('a visible step is announced to the page and has no time limit of ours', async () => {
  const { check, widgets, interactive } = pretend();
  const asked = check.getToken();
  await tick();
  widgets[0].options['before-interactive-callback']();
  assert.deepEqual(interactive, [true]);
  await new Promise((resolve) => setTimeout(resolve, 80));
  widgets[0].options.callback('slow');
  assert.equal(await asked, 'slow');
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

test('no token when the script, the widget or Cloudflare fails: the API decides then', async () => {
  assert.equal(
    await pretend({ load: async () => null }).check.getToken(),
    null,
  );
  assert.equal(
    await pretend({ load: () => new Promise(() => {}) }).check.getToken(),
    null,
    'a script that never answers',
  );
  assert.equal(
    await pretend({
      load: async () => ({
        render() {
          throw new Error('bad site key');
        },
        remove() {},
      }),
    }).check.getToken(),
    null,
  );
  for (const name of [
    'error-callback',
    'timeout-callback',
    'unsupported-callback',
  ]) {
    const { check, widgets } = pretend();
    const asked = check.getToken();
    await tick();
    widgets[0].options[name]();
    assert.equal(await asked, null, name);
  }
  const silent = pretend();
  assert.equal(await silent.check.getToken(), null, 'a widget that never ends');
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
