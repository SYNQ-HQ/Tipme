import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import {
  beginSignInWait,
  SIGN_IN_GATE_SCRIPT,
  SIGN_IN_GATE_STARTED,
  SIGN_IN_WAIT_CLASS,
  SIGN_IN_WAIT_MS,
} from '../src/lib/sign-in-gate.ts';
import { SIGNED_IN_HINT_KEY } from '../src/lib/signed-in-hint.ts';

// Owner, 15 Dec 2026: a signed-in person opening /sign-in never sees the form flash. A head script
// reads the browser's signed-in note before first paint and holds the card in a waiting state.

function run(note, { throws = false } = {}) {
  const classes = new Set();
  const timers = [];
  const sandbox = {
    document: {
      documentElement: {
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
        },
      },
    },
    localStorage: {
      getItem(k) {
        if (throws) throw new Error('blocked');
        return k === SIGNED_IN_HINT_KEY ? note : null;
      },
    },
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    Date: { now: () => 1000 },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(SIGN_IN_GATE_SCRIPT, sandbox);
  return { classes, timers, win: sandbox };
}

test('with the signed-in note, the card waits; never longer than the time limit', () => {
  const { classes, timers, win } = run('1');
  assert.ok(classes.has(SIGN_IN_WAIT_CLASS));
  // The start time the check keeps as its own deadline.
  assert.equal(win[SIGN_IN_GATE_STARTED], 1000);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, SIGN_IN_WAIT_MS);
  assert.ok(SIGN_IN_WAIT_MS <= 3000);
  // The check never answered: the form shows.
  timers[0].fn();
  assert.equal(classes.has(SIGN_IN_WAIT_CLASS), false);
});

test('without the note, or with storage blocked, the form shows as today', () => {
  for (const [note, opts] of [
    [null, {}],
    ['0', {}],
    ['1', { throws: true }],
  ]) {
    const { classes, timers } = run(note, opts);
    assert.equal(classes.size, 0, String(note));
    assert.equal(timers.length, 0, String(note));
  }
});

function root(initial = false) {
  const classes = new Set(initial ? [SIGN_IN_WAIT_CLASS] : []);
  return {
    classes,
    classList: {
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    },
  };
}

test('full load: the check keeps the script’s deadline and never re-hides a shown form', () => {
  // Hydrated 1 s after the script: 2 s left, class untouched.
  const win = { [SIGN_IN_GATE_STARTED]: 10_000 };
  const r = root(true);
  assert.equal(beginSignInWait(win, r, true, 11_000), SIGN_IN_WAIT_MS - 1000);
  assert.ok(r.classes.has(SIGN_IN_WAIT_CLASS));
  // Used once: the next visit (a client navigation) starts fresh.
  assert.equal(SIGN_IN_GATE_STARTED in win, false);
  // Hydrated after the limit: the form, already shown, stays shown.
  const late = root(false);
  assert.equal(
    beginSignInWait({ [SIGN_IN_GATE_STARTED]: 10_000 }, late, true, 14_500),
    0,
  );
  assert.equal(late.classes.has(SIGN_IN_WAIT_CLASS), false);
});

test('client navigation: the note decides now, with a full time limit', () => {
  const member = root(false);
  assert.equal(beginSignInWait({}, member, true, 0), SIGN_IN_WAIT_MS);
  assert.ok(member.classes.has(SIGN_IN_WAIT_CLASS));
  // A stale class from an earlier visit is dropped for a signed-out browser.
  const visitor = root(true);
  assert.equal(beginSignInWait({}, visitor, false, 0), SIGN_IN_WAIT_MS);
  assert.equal(visitor.classes.has(SIGN_IN_WAIT_CLASS), false);
});

const css = readFileSync(
  new URL('../src/app/globals.css', import.meta.url),
  'utf8',
);

test('CSS: the waiting line is hidden unless waiting; waiting keeps the form’s box', () => {
  assert.match(css, /\.signin-wait \{\s*display: none;/);
  // visibility, not display: the card keeps its size, so nothing moves when the form shows.
  assert.match(
    css,
    /html\.tm-signin-wait \.signin-gate > :not\(\.signin-wait\) \{\s*visibility: hidden;/,
  );
  assert.match(
    css,
    /html\.tm-signin-wait \.signin-wait \{[^}]*position: absolute;/,
  );
});
