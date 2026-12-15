import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { LANDING_HEAD_SCRIPT } from '../src/lib/landing/head-script.ts';
import { MEMBER_CLASS, memberFromStorage } from '../src/lib/landing/member.ts';
import { applyLandingRoot } from '../src/lib/landing/root-state.ts';
import { signedInRedirect } from '../src/lib/safe-next.ts';
import { SIGNED_IN_HINT_KEY } from '../src/lib/signed-in-hint.ts';
import {
  ClaimForm,
  FinalCta,
  Nav,
  Pricing,
  createElement,
  renderToStaticMarkup,
} from './landing-render.mjs';

// Owner, 15 Dec 2026: signed-in people are not visitors. Home swaps its sign-in and claim calls to
// action for the dashboard, and /sign-in sends a signed-in person on.

const origin = 'http://localhost:3000';

test('/sign-in: a signed-in answer goes on to the safe next, anything else shows the form', () => {
  // 200: has a page. 404: signed in with no page yet (the dashboard routes them on, as today).
  assert.equal(signedInRedirect(200, null, origin), '/dashboard');
  assert.equal(signedInRedirect(404, null, origin), '/dashboard');
  assert.equal(
    signedInRedirect(200, '/dashboard/tips?status=paid', origin),
    '/dashboard/tips?status=paid',
  );
  assert.equal(signedInRedirect(200, '/ops/people', origin), '/ops/people');
  assert.equal(signedInRedirect(200, '/pro', origin), '/pro');
  // Signed out, or the API couldn't say: the form, never a guess.
  for (const status of [401, 0, 403, 500, 503])
    assert.equal(signedInRedirect(status, '/dashboard', origin), null);
});

test('/sign-in: the redirect never leaves the site (open redirect)', () => {
  for (const evil of [
    '//evil.com',
    '/\\evil.com',
    '/%5Cevil.com',
    '/\t/evil.com',
    'https://evil.com/dashboard',
    'javascript:alert(1)',
    '/sign-in',
    '/',
    '',
  ])
    assert.equal(signedInRedirect(200, evil, origin), '/dashboard', evil);
});

const storage = (value) => ({
  getItem: (k) => (k === SIGNED_IN_HINT_KEY ? value : null),
  setItem() {},
});

test('the member flag reads the same browser hint as the site header', () => {
  assert.equal(SIGNED_IN_HINT_KEY, 'tipme:signed-in');
  assert.equal(memberFromStorage(storage('1')), true);
  assert.equal(memberFromStorage(storage(null)), false);
  assert.equal(memberFromStorage(storage('0')), false);
  assert.equal(
    memberFromStorage({
      getItem() {
        throw new Error('blocked');
      },
    }),
    false,
  );
  assert.equal(memberFromStorage(undefined), false);
});

function stubRoot() {
  const classes = new Set();
  return {
    classes,
    setAttribute() {},
    removeAttribute() {},
    getAttribute: () => null,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
    },
  };
}

function stubWindow(hint, { throws = false } = {}) {
  const root = stubRoot();
  const win = {
    location: { search: '?date=none' },
    document: { documentElement: root },
    navigator: { language: 'en-US' },
    matchMedia: () => ({ matches: false }),
    localStorage: throws
      ? {
          getItem() {
            throw new Error('blocked');
          },
        }
      : storage(hint),
    Intl: {
      DateTimeFormat: () => ({
        resolvedOptions: () => ({ timeZone: 'Africa/Lagos' }),
      }),
    },
  };
  win.window = win;
  return { win, root };
}

function runHead(win) {
  const sandbox = { ...win, URLSearchParams, Date, Number, String };
  sandbox.window = sandbox;
  vm.runInNewContext(LANDING_HEAD_SCRIPT, sandbox);
}

test('the head script marks <html> before first paint only when the hint says signed in', () => {
  for (const [hint, opts, expected] of [
    ['1', {}, true],
    [null, {}, false],
    ['0', {}, false],
    [null, { throws: true }, false],
  ]) {
    const { win, root } = stubWindow(hint, opts);
    runHead(win);
    assert.equal(root.classes.has(MEMBER_CLASS), expected, String(hint));
    // The rest of the head script still ran.
    assert.ok(root.classes.has('tm-landing'));
  }
});

test('a client navigation to Home sets the same flag, and leaving removes it', () => {
  for (const [hint, expected] of [
    ['1', true],
    [null, false],
  ]) {
    const { win, root } = stubWindow(hint);
    const cleanup = applyLandingRoot(win);
    assert.equal(root.classes.has(MEMBER_CLASS), expected);
    cleanup();
    assert.equal(root.classes.has(MEMBER_CLASS), false);
  }
});

const css = readFileSync(
  new URL('../src/components/landing/styles/shared.css', import.meta.url),
  'utf8',
);

test('CSS shows one set: visitors (no flag, or no script) see today’s page', () => {
  assert.match(
    css,
    /html:not\(\.tm-member\) \.lp \.for-member,\s*html\.tm-member \.lp \.for-guest\s*\{\s*display:\s*none\s*!important;?\s*\}/,
  );
});

const fees = Promise.resolve({ freePercent: 5, proPercent: 3 });
const businessCta = (label) => createElement('a', { href: '/b' }, label);

test('the nav: Sign in and Claim are guest-only; one Open dashboard pill for members', () => {
  const html = renderToStaticMarkup(createElement(Nav));
  assert.match(
    html,
    /<a href="\/sign-in" class="hide-s for-guest">Sign in<\/a>/,
  );
  assert.match(
    html,
    /<a href="#claim" class="pill pill-purple pill-sm for-guest">Claim your handle →<\/a>/,
  );
  assert.match(
    html,
    /<a href="\/dashboard" class="pill pill-purple pill-sm for-member">Open dashboard →<\/a>/,
  );
  // The phone menu: Sign in and its Claim pill for guests, the dashboard pill for members.
  assert.match(
    html,
    /<li class="for-guest"[^>]*><a href="\/sign-in">Sign in<\/a><\/li>/,
  );
  assert.match(
    html,
    /<a class="pill pill-purple for-guest" href="#claim">Claim your handle →<\/a>/,
  );
  assert.match(
    html,
    /<a class="pill pill-purple for-member" href="\/dashboard">Open dashboard →<\/a>/,
  );
});

test('the hero: the claim form and its lines are guest-only; members get the dashboard pill', () => {
  const html = renderToStaticMarkup(createElement(ClaimForm));
  assert.match(html, /<form class="claim for-guest" id="claim"/);
  assert.match(html, /<div class="small for-guest" id="claimHint">/);
  assert.match(html, /<div class="small claimshort for-guest" id="claimShort"/);
  assert.match(
    html,
    /<div class="claim for-member"><a href="\/dashboard" class="pill pill-ink">Go to your dashboard →<\/a><\/div>/,
  );
});

test('Pricing’s Start free and the final Claim are guest-only, with dashboard twins', () => {
  const pricing = renderToStaticMarkup(
    createElement(Pricing, { fees, businessCta }),
  );
  assert.match(
    pricing,
    /<a href="\/sign-up" class="pill pill-ink for-guest">Start free<\/a>/,
  );
  assert.match(
    pricing,
    /<a href="\/dashboard" class="pill pill-ink for-member">Go to your dashboard<\/a>/,
  );
  const final = renderToStaticMarkup(createElement(FinalCta));
  assert.match(
    final,
    /class="pill pill-white finalcta for-guest" id="finalCta"/,
  );
  assert.match(
    final,
    /<a href="\/dashboard" class="pill pill-white finalcta for-member">Go to your dashboard →<\/a>/,
  );
});
