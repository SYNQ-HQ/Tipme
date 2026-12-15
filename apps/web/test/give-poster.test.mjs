import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  giveRetryHref,
  panelWearsLook,
  createSwitchReader,
  sayParts,
} from '../src/lib/giving/give-poster.ts';

// The poster public giving page (the Giving board's G2, approved 15 Dec 2026): its pure decisions.
// Presentation only: every read, rule and start is today's give form's.

test('the retry link is the address the giver opened, with a QR visit kept', () => {
  assert.equal(giveRetryHref('grace', [], false), '/give/grace');
  assert.equal(
    giveRetryHref('grace', ['ikeja', 'tithe'], true),
    '/give/grace/ikeja/tithe?src=qr',
  );
  // Each part is encoded on its own, so a slash or a space can't change the address.
  assert.equal(giveRetryHref('gr ace', ['a/b'], false), '/give/gr%20ace/a%2Fb');
});

test('the step panel wears the organisation’s Look for every style but Classic (board Q6)', () => {
  assert.equal(panelWearsLook('classic'), false);
  for (const style of ['stage', 'journal', 'linen', 'clear'])
    assert.equal(panelWearsLook(style), true);
});

test('the sentence under a big word: its one coloured phrase, split out of today’s words', () => {
  assert.deepEqual(
    sayParts(
      'Check the link, or ask the organisation for its TipMe link or QR code.',
      'TipMe link or QR code',
    ),
    [
      'Check the link, or ask the organisation for its ',
      'TipMe link or QR code',
      '.',
    ],
  );
  // A phrase the words no longer hold: the words alone, never a made-up highlight.
  assert.deepEqual(sayParts('Something else.', 'missing'), [
    'Something else.',
    '',
    '',
  ]);
});

test('the switch on /give is read at most once per window, shared, and a failure keeps the last answer', async () => {
  let t = 0;
  let calls = 0;
  let answer = Promise.resolve({ dashboardPoster: true });
  const read = createSwitchReader({
    read: () => {
      calls += 1;
      return answer;
    },
    now: () => t,
    okMs: 15_000,
    failedMs: 5_000,
  });
  // Two pages at the same moment share one request.
  assert.deepEqual(await Promise.all([read(), read()]), [true, true]);
  assert.equal(calls, 1);
  t = 14_999;
  assert.equal(await read(), true);
  assert.equal(calls, 1);
  // A failed read keeps the last answer for a few seconds, then asks again.
  t = 15_000;
  answer = Promise.reject(new Error('down'));
  assert.equal(await read(), true);
  assert.equal(calls, 2);
  t = 19_999;
  assert.equal(await read(), true);
  assert.equal(calls, 2);
  t = 20_000;
  answer = Promise.resolve({ dashboardPoster: false });
  assert.equal(await read(), false);
  assert.equal(calls, 3);
});

test('with nothing read yet, a failed or unreadable switch is off: today’s page', async () => {
  const failed = createSwitchReader({
    read: () => Promise.reject(new Error('down')),
    now: () => 0,
  });
  assert.equal(await failed(), false);
  const odd = createSwitchReader({
    read: async () => 'nonsense',
    now: () => 0,
  });
  assert.equal(await odd(), false);
});
