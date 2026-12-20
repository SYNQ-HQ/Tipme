import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  paidHere,
  payNoteOf,
  payWordsOf,
  SHARE_LINK,
  shareLineOf,
  STARTED_NOTE,
} from '../src/lib/hosted-checkout-notes.ts';

// The hosted checkout's notes (the public board's C2, C3 and C6, owner 17 Dec 2026).

test('a payment already in progress: the amber note, and Pay continues it', () => {
  const note = payNoteOf('PAYMENT_IN_PROGRESS', 'shop.example.com');
  assert.equal(note.tone, 'warn');
  assert.equal(note.title, 'This tip is already being paid');
  assert.equal(
    note.body,
    'Pay was pressed in another tab or window. Finish there, or continue here: it’s still one tip and one payment.',
  );
  assert.equal(note.carryOn, true);
  assert.equal(STARTED_NOTE.carryOn, true);
  assert.equal(STARTED_NOTE.tone, 'calm');
});

test('not taking tips is one neutral message that never says why', () => {
  const note = payNoteOf('TIPPING_NOT_OPEN', 'shop.example.com');
  assert.equal(note.tone, 'calm');
  assert.equal(note.title, 'Tips can’t be taken here right now');
  assert.equal(note.body, 'You haven’t been charged. Please try again later.');
  assert.equal(note.dead, undefined);
  assert.doesNotMatch(
    `${note.title} ${note.body}`,
    /pause|revok|hold|key|switch|developer|shop/i,
  );
});

test('a page that can’t be paid out gets the same neutral note, with no Try again', () => {
  assert.deepEqual(
    payNoteOf('PAYMENT_ACCOUNT_REQUIRED', 'shop.example.com'),
    payNoteOf('TIPPING_NOT_OPEN', 'shop.example.com'),
  );
  for (const code of [
    'PAYMENT_START_REJECTED',
    'DEPENDENCY_UNAVAILABLE',
    'PROVIDER_OUTCOME_UNKNOWN',
  ]) {
    assert.equal(payNoteOf(code, null).title, 'Payment not started', code);
  }
});

test('a tip that can’t be paid any more sends people back, without “You haven’t been charged”', () => {
  const note = payNoteOf('TIP_NOT_PAYABLE', 'shop.example.com');
  assert.equal(note.title, 'This tip can’t be paid any more');
  assert.equal(note.body, 'Go back to shop.example.com for a new one.');
  assert.equal(note.dead, true);
  assert.doesNotMatch(note.body, /charged/);
  assert.equal(
    payNoteOf('TIP_NOT_PAYABLE', null).body,
    'Go back to the site you came from for a new one.',
  );
});

test('too many tries, no connection and anything else keep Try again', () => {
  assert.deepEqual(payNoteOf('RATE_LIMITED', null), {
    tone: 'warn',
    title: 'Please wait a minute',
    body: 'Too many tries from this connection. Wait a minute, then try again.',
  });
  assert.deepEqual(payNoteOf('NETWORK', null), {
    tone: 'bad',
    title: 'We couldn’t reach TipMe',
    body: 'Check your connection and try again.',
  });
  assert.deepEqual(payNoteOf('INTERNAL', null), {
    tone: 'bad',
    title: 'Payment not started',
    body: 'Something went wrong. Please try again.',
  });
});

test('only the tab holding the receipt’s token paid the tip', () => {
  const tipId = '0193f3c2-0000-7000-8000-000000000001';
  const store = (map) => ({ getItem: (key) => map[key] ?? null });
  assert.equal(
    paidHere(store({ [`tipme.token.${tipId}`]: 'secret' }), tipId),
    true,
  );
  assert.equal(paidHere(store({}), tipId), false);
  assert.equal(paidHere(store({ 'tipme.token.x': 'secret' }), null), false);
  assert.equal(paidHere(undefined, tipId), false);
  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(paidHere(throwing, tipId), false);
});

// C1's sharing line and fields (owner, 20 Dec 2026): who may see the supporter's name and message.

test('the sharing line names the app, else the site, else the site that sent you here', () => {
  assert.equal(
    shareLineOf({ appName: 'Example App', returnHost: 'shop.example.com' }),
    'Your name and message may be shared with Example App.',
  );
  assert.equal(
    shareLineOf({ appName: null, returnHost: 'shop.example.com' }),
    'Your name and message may be shared with shop.example.com.',
  );
  assert.equal(
    shareLineOf({ returnHost: null }),
    'Your name and message may be shared with the site that sent you here.',
  );
  assert.equal(
    shareLineOf({ appName: '  ', returnHost: null }),
    'Your name and message may be shared with the site that sent you here.',
  );
  // No apps-and-sites section on the privacy notice yet: the notice itself.
  assert.equal(SHARE_LINK, '/legal/privacy');
});

test('Pay sends the fields as left, trimmed; an empty field sends none', () => {
  assert.deepEqual(payWordsOf(' Tobi ', ' Thanks! '), {
    supporterName: 'Tobi',
    message: 'Thanks!',
  });
  // Empty means removed: sent as empty, so the site's own words are not used instead.
  assert.deepEqual(payWordsOf('', '   '), { supporterName: '', message: '' });
});
