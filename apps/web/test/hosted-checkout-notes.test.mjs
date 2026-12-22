import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  paidHere,
  nextWordsOf,
  payNoteOf,
  payBodyOf,
  payFeeOf,
  payWordsOf,
  SHARE_LINK,
  tipFromOf,
  wordsEditable,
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

// Step 9 (review I-2): the app's fee changed between the page and Pay: nothing charged, the page
// shows the new total and Pay carries on with it.
test('an app fee that changed: the amber note, and the page shows the new total', () => {
  const note = payNoteOf('APP_FEE_CHANGED', 'shop.example.com');
  assert.equal(note.tone, 'warn');
  assert.equal(note.title, 'The app’s fee changed');
  assert.equal(
    note.body,
    'You haven’t been charged. Check the new total, then pay.',
  );
  assert.equal(note.dead, undefined);
  assert.equal(note.carryOn, true);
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
  // An app's checkout whose name can't be read never names a site (review m-5).
  assert.equal(
    shareLineOf({
      appName: null,
      viaApp: true,
      returnHost: 'shop.example.com',
    }),
    'Your name and message may be shared with the app that sent you here.',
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

// Round 1 of the review: when the fields show, and what Pay sends.

test('the fields show only on C1: pending, with no note, from an API that takes Pay’s words', () => {
  const view = { status: 'pending', message: null };
  assert.equal(wordsEditable(view, null), true);
  // I-1: board C6 (a refusal with Try again) has no fields.
  assert.equal(
    wordsEditable(view, { tone: 'calm', title: 't', body: 'b' }),
    false,
  );
  // I-2: an older API sends no `message` at all, and would ignore the fields: keep "Tip from".
  assert.equal(wordsEditable({ status: 'pending' }, null), false);
  assert.equal(wordsEditable({ status: 'paying', message: null }, null), false);
});

test('Pay sends the words only while they can still be the tip’s', () => {
  const words = { name: ' Bola ', message: '' };
  // Pending, from an API that takes words: what the supporter left, even after a refusal hid the fields.
  assert.deepEqual(payBodyOf({ status: 'pending', message: 'x' }, words), {
    supporterName: 'Bola',
    message: '',
  });
  // Paying: the tip holds its words already; nothing is sent.
  assert.deepEqual(payBodyOf({ status: 'paying', message: null }, words), {});
  // An older API: nothing the supporter didn't see.
  assert.deepEqual(payBodyOf({ status: 'pending' }, words), {});
});

test('once Pay is pressed the fields and sharing line are gone for good, busy and Try again too', () => {
  // Review I-B: boards C2 (taking you there) and C6 draw neither, so no flash on a retry.
  const view = { status: 'pending', message: 'Hi' };
  assert.equal(wordsEditable(view, null, false), true);
  assert.equal(wordsEditable(view, null, true), false);
});

test('“Tip from” is what the supporter left once Pay is pressed, never the site’s pre-fill', () => {
  // Review I-A and ruling m-A.
  const pending = { status: 'pending', message: 'Hi', supporterName: 'Tobi' };
  // C1: the field shows the name, so no line.
  assert.equal(tipFromOf(pending, 'Tobi', false), null);
  // Pressed (busy, C2, C6): the typed name, trimmed, or no line when cleared.
  assert.equal(tipFromOf(pending, '  Bola A. ', true), 'Bola A.');
  assert.equal(tipFromOf(pending, '', true), null);
  assert.equal(tipFromOf(pending, '   ', true), null);
  // A refusal's re-read may say paying (another tab): still this tab's own choice.
  assert.equal(
    tipFromOf(
      { status: 'paying', message: null, supporterName: null },
      'Bola',
      true,
    ),
    'Bola',
  );
  // Reloaded mid-payment: the view has no name, so no line.
  assert.equal(
    tipFromOf(
      { status: 'paying', message: null, supporterName: null },
      '',
      false,
    ),
    null,
  );
  // An older API (no message key) keeps its read-only line from the view.
  assert.equal(
    tipFromOf({ status: 'pending', supporterName: 'Tobi' }, 'Tobi', true),
    'Tobi',
  );
  assert.equal(
    tipFromOf({ status: 'paying', supporterName: 'Tobi' }, '', false),
    'Tobi',
  );
});

// Round 7 (re-review R6-1): Pay carries `appFeeMinor` only when the page showed a fee. With none
// it is left out (the API reads absent as '0'), so a web deployed before an API without the field
// still pays app checkouts with no fee.
test('Pay sends the app fee only when the page showed one', () => {
  const fee = {
    appName: 'Example Books',
    feeMinor: '25000',
    totalMinor: '525000',
  };
  assert.deepEqual(payFeeOf({ appFee: fee }), { appFeeMinor: '25000' });
  assert.deepEqual(payFeeOf({ appFee: null }), {});
  assert.deepEqual(payFeeOf({}), {});
  assert.deepEqual(payFeeOf(null), {});
  assert.deepEqual(payFeeOf({ appFee: { ...fee, feeMinor: '0' } }), {});
});

test('the page’s own payment (board PY5) changes words only, and only when the API says so', () => {
  const today = nextWordsOf({});
  assert.equal(today.own, false);
  assert.equal(
    today.trust,
    'You pay on our payment partner’s secure page, by card or bank. TipMe never stores your card details.',
  );
  assert.equal(today.busy, 'Taking you there');
  assert.equal(today.started, STARTED_NOTE);
  const own = nextWordsOf({ ownPage: true });
  assert.equal(own.own, true);
  assert.equal(own.busy, 'One moment');
  assert.equal(
    own.trust,
    'Next, pay by card or bank transfer. TipMe never sees your card details.',
  );
  assert.equal(
    own.started.body,
    'Continue to finish. It’s still one tip and one payment.',
  );
  assert.equal(own.started.carryOn, true);
  // Our own page is where they pay, so nothing sends them to the partner's.
  assert.doesNotMatch(JSON.stringify(own), /partner/);
});
