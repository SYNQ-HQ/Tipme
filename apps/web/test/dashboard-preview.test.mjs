import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  previewAddProblem,
  previewAnswer,
  previewCookieAction,
  previewCookieRequest,
  previewCookieSettings,
  previewListHint,
  previewRefreshNeeded,
  previewToggleShown,
} from '../src/lib/dashboard-preview.ts';

// Preview emails for the new dashboard (owner, 13 Dec 2026; security review M2, M3). The API's
// sealed ticket is kept in the website's own HttpOnly cookie, set only by the website's own route,
// so the server can ask which dashboard to draw; the shell refreshes once when what it drew differs
// from what the API says now.

// The API's shape: one sealed base64url token.
const TICKET = 'A'.repeat(30) + '_-' + 'b'.repeat(40);
const DAY_SECONDS = 86_400;

test('the cookie is HttpOnly, Secure, Lax, site-wide, and lasts 30 days', () => {
  assert.deepEqual(previewCookieSettings('staging.usetipme.xyz'), {
    name: 'tipme_dashboard_preview',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * DAY_SECONDS,
  });
});

test('Secure is dropped only for plain-HTTP local development', () => {
  for (const host of ['localhost:3110', '127.0.0.1:3000', 'localhost'])
    assert.equal(previewCookieSettings(host).secure, false, host);
  assert.equal(previewCookieSettings('localhost.evil.test').secure, true);
});

const ask = (body, headers = { csrf: '1', site: 'same-origin' }) =>
  previewCookieRequest({ csrf: headers.csrf, fetchSite: headers.site, body });

test('the website’s route keeps a ticket of the API’s shape, or clears with null', () => {
  assert.deepEqual(ask({ ticket: TICKET }), { kind: 'set', ticket: TICKET });
  assert.deepEqual(ask({ ticket: null }), { kind: 'clear' });
  // Browsers that send no Sec-Fetch-Site still need the CSRF header.
  assert.deepEqual(ask({ ticket: null }, { csrf: '1', site: null }), {
    kind: 'clear',
  });
});

test('the route refuses anything else, and anything from another site', () => {
  for (const body of [
    null,
    {},
    { ticket: 5 },
    { ticket: 'a;b' },
    { ticket: `${TICKET}; Domain=evil` },
    { ticket: 'short' },
    { ticket: TICKET, extra: 1 },
  ])
    assert.deepEqual(
      ask(body),
      { kind: 'refuse', status: 400 },
      JSON.stringify(body),
    );
  assert.deepEqual(
    ask({ ticket: TICKET }, { csrf: null, site: 'same-origin' }),
    {
      kind: 'refuse',
      status: 403,
    },
  );
  assert.deepEqual(ask({ ticket: TICKET }, { csrf: '1', site: 'cross-site' }), {
    kind: 'refuse',
    status: 403,
  });
});

const answer = (over = {}) => ({
  canChoose: true,
  useNew: true,
  on: true,
  ticket: TICKET,
  ...over,
});

test('the shell keeps (renews) a ticket whenever the API issues one', () => {
  assert.equal(previewCookieAction(false, answer()), 'set');
  assert.equal(previewCookieAction(true, answer()), 'set');
});

test('the shell clears the cookie when the server drew the new dashboard for someone who shouldn’t see it', () => {
  // Another person's ticket left in a shared browser, or a choice made on another device.
  assert.equal(
    previewCookieAction(
      true,
      answer({ canChoose: false, useNew: false, on: false, ticket: null }),
    ),
    'clear',
  );
  assert.equal(
    previewCookieAction(
      true,
      answer({ useNew: false, on: false, ticket: null }),
    ),
    'clear',
  );
});

test('otherwise the shell sends nothing (no request for everyone else on every load)', () => {
  // Not listed, today's drawn.
  assert.equal(
    previewCookieAction(
      false,
      answer({ canChoose: false, useNew: false, on: false, ticket: null }),
    ),
    'none',
  );
  // The switch on: everyone's new, no ticket needed.
  assert.equal(
    previewCookieAction(
      true,
      answer({ canChoose: false, on: true, ticket: null }),
    ),
    'none',
  );
});

test('the API’s answer is read only when every field has its type', () => {
  const good = answer();
  assert.deepEqual(previewAnswer(good), good);
  assert.deepEqual(previewAnswer({ ...good, ticket: null }), {
    ...good,
    ticket: null,
  });
  for (const bad of [
    null,
    'x',
    { ...good, on: 'yes' },
    { ...good, canChoose: undefined },
    { ...good, ticket: 5 },
  ])
    assert.equal(previewAnswer(bad), null);
});

test('the shell refreshes only when the drawn dashboard differs from the answer', () => {
  const plain = (on) => ({ canChoose: true, useNew: on, on, ticket: null });
  assert.equal(previewRefreshNeeded(false, plain(true)), true);
  assert.equal(previewRefreshNeeded(true, plain(false)), true);
  assert.equal(previewRefreshNeeded(true, plain(true)), false);
  assert.equal(previewRefreshNeeded(false, plain(false)), false);
});

test('the toggle shows only for a listed person with a page while the switch is off', () => {
  assert.equal(previewToggleShown(answer(), true), true);
  assert.equal(
    previewToggleShown(answer({ useNew: false, on: false }), true),
    true,
  );
  assert.equal(previewToggleShown(answer({ canChoose: false }), true), false);
  assert.equal(
    previewToggleShown(answer(), false),
    false,
    'no page: business-only login',
  );
  assert.equal(previewToggleShown(null, true), false, 'not answered yet');
});

test('Ops: the add form asks for an address and a reason before sending', () => {
  const reason = 'Testing the new dashboard on staging';
  assert.equal(previewAddProblem('tester@example.com', reason), null);
  assert.equal(
    previewAddProblem('', reason),
    'Enter the email address of the person’s TipMe account.',
  );
  assert.equal(
    previewAddProblem('tester', reason),
    'Enter the email address of the person’s TipMe account.',
  );
  assert.equal(
    previewAddProblem('tester@example.com', 'short'),
    'Please write a reason of at least 10 characters.',
  );
});

test('Ops: the list says what it does with the switch off, and with it on', () => {
  assert.match(previewListHint(false), /While the switch is off/);
  assert.match(previewListHint(false), /start on the new one/);
  assert.match(
    previewListHint(true),
    /The switch is on, so everyone sees the new dashboard/,
  );
});
