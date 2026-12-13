import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  previewAnswer,
  previewCookie,
  previewRefreshNeeded,
} from '../src/lib/dashboard-preview.ts';

// Preview emails for the new dashboard (owner, 13 Dec 2026): the browser keeps the API's ticket in
// the web's own cookie, so the server can ask which dashboard to draw; the shell refreshes once when
// what it drew differs from what the API says now.

const TICKET = 'MDAwMDAwMDA.c2lnbmF0dXJl_-';

test('a ticket is kept for a year, for the whole site, Lax, Secure over HTTPS', () => {
  assert.equal(
    previewCookie(TICKET, true),
    `tipme_dashboard_preview=${TICKET}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
  );
  assert.equal(
    previewCookie(TICKET, false),
    `tipme_dashboard_preview=${TICKET}; Path=/; Max-Age=31536000; SameSite=Lax`,
  );
});

test('no ticket clears the cookie', () => {
  assert.equal(
    previewCookie(null, true),
    'tipme_dashboard_preview=; Path=/; Max-Age=0; SameSite=Lax; Secure',
  );
});

test('a ticket that is not the API’s shape is never written (it clears instead)', () => {
  for (const bad of ['a;b.c', 'a.b; Domain=evil', 'only', 'a.b.c', ' a.b'])
    assert.match(previewCookie(bad, false), /=; Path=\/; Max-Age=0;/, bad);
});

test('the API’s answer is read only when every field has its type', () => {
  const good = { canChoose: true, useNew: true, on: true, ticket: TICKET };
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
  const answer = (on) => ({ canChoose: true, useNew: on, on, ticket: null });
  assert.equal(previewRefreshNeeded(false, answer(true)), true);
  assert.equal(previewRefreshNeeded(true, answer(false)), true);
  assert.equal(previewRefreshNeeded(true, answer(true)), false);
  assert.equal(previewRefreshNeeded(false, answer(false)), false);
});

test('Ops: the add form asks for an address and a reason before sending', async () => {
  const { previewAddProblem } = await import('../src/lib/dashboard-preview.ts');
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
