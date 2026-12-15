import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  giveRetryHref,
  panelWearsLook,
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
