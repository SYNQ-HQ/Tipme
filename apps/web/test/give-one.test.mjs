import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  giftKey,
  giveCheck,
  giveTrouble,
  giveWho,
  giftWords,
} from '../src/lib/giving/give-one.ts';

// The redesigned giving page (batch 11, approved 27 Dec 2026): what it's for, how much and the rest on
// one form. The rules are today's steps' (give-flow.ts, give-api.ts), asked all at once.

const OFFERING = { slug: 'offering', name: 'Offering', icon: 'gift' };
const OTHER = { slug: 'other', name: 'Other', icon: 'dots' };
const page = (over = {}) => ({
  organisation: {
    slug: 'grace',
    name: 'Grace Assembly',
    logoPath: null,
    coverPath: null,
    verified: true,
    takingGifts: true,
    look: { style: 'classic', accent: null },
  },
  branch: null,
  branches: null,
  category: null,
  categories: [OFFERING, OTHER],
  askName: true,
  asksPurpose: true,
  quickPicksMinor: ['200000', '500000', '1000000'],
  minMinor: '200000',
  maxMinor: '50000000',
  canonicalPath: '/give/grace',
  ...over,
});
const typed = (over = {}) => ({
  categorySlug: 'offering',
  selection: '500000',
  custom: '',
  email: '',
  shareContact: false,
  ...over,
});

test('a chosen purpose and amount are all it needs', () => {
  assert.deepEqual(giveCheck(typed(), page()), {
    amountMinor: 500_000n,
    problems: {},
  });
});

test('everything wrong is said at once, each in its own place', () => {
  const { amountMinor, problems } = giveCheck(
    typed({ categorySlug: null, selection: '', email: 'ngozi@' }),
    page(),
  );
  assert.equal(amountMinor, null);
  assert.deepEqual(problems, {
    purpose: 'Choose what your gift is for.',
    amount: 'Choose an amount, or type one.',
    email: 'Check the email address, or leave it empty.',
  });
});

test('a typed amount: the page’s own smallest and largest, and what it can’t read', () => {
  const amount = (custom, over) =>
    giveCheck(typed({ selection: 'other', custom }), page(over));
  assert.equal(amount('7,500').amountMinor, 750_000n);
  assert.equal(amount(' 500,000 ').amountMinor, 50_000_000n);
  assert.equal(amount('500').problems.amount, 'The smallest gift is ₦2,000.');
  assert.equal(
    amount('500,001').problems.amount,
    'The largest gift is ₦500,000.',
  );
  assert.equal(
    amount('five thousand').problems.amount,
    'Type the amount in naira, like 5,000.',
  );
  assert.equal(amount('').problems.amount, 'Choose an amount, or type one.');
  assert.equal(amount('1,234,567', { maxMinor: null }).amountMinor, 123456700n);
  for (const bad of ['500', '500,001', 'x', ''])
    assert.equal(amount(bad).amountMinor, null, bad);
});

test('a quick amount outside the limits is refused too', () => {
  const { amountMinor, problems } = giveCheck(
    typed({ selection: '1000000' }),
    page({ maxMinor: '900000' }),
  );
  assert.equal(amountMinor, null);
  assert.equal(problems.amount, 'The largest gift is ₦9,000.');
});

test('sharing is the email: a tick with none is refused, never dropped', () => {
  assert.equal(
    giveCheck(typed({ shareContact: true, email: '  ' }), page()).problems
      .email,
    'Add your email to share it, or untick the box.',
  );
  assert.deepEqual(
    giveCheck(typed({ shareContact: true, email: ' a@b.co ' }), page())
      .problems,
    {},
  );
});

test('the line above the button says who it goes to and what for', () => {
  assert.deepEqual(giveWho(page(), OFFERING), {
    to: 'Grace Assembly',
    towards: 'Offering',
  });
  const ikeja = { slug: 'ikeja', name: 'Ikeja', city: 'Lagos' };
  assert.deepEqual(giveWho(page({ branch: ikeja }), OTHER), {
    to: 'Grace Assembly, Ikeja',
    towards: null,
  });
});

test('a gift that didn’t start says so, that no money was taken, and what to do', () => {
  const trouble = (code) => giveTrouble(code, page());
  for (const code of ['NETWORK', 'RATE_LIMITED', 'INTERNAL_ERROR']) {
    assert.equal(trouble(code).title, 'Your gift hasn’t started', code);
    assert.equal(trouble(code).next, 'again', code);
    assert.equal(trouble(code).tone, 'bad', code);
  }
  assert.match(trouble('NETWORK').words, /No money was taken\.$/);
  // Nothing a retry can fix is offered again.
  for (const code of [
    'GIVING_NOT_TAKING_GIFTS',
    'GIVING_ORGANISATION_NOT_FOUND',
    'NOT_FOUND',
  ]) {
    assert.equal(trouble(code).title, 'Grace Assembly isn’t taking gifts now');
    assert.equal(trouble(code).next, 'stop', code);
  }
  for (const code of ['GIVING_NOT_OPEN', 'GIVING_COLLECTION_NOT_CHOSEN']) {
    assert.equal(trouble(code).title, 'Paying online isn’t open right now');
    assert.equal(trouble(code).next, 'stop', code);
    // The organisation did nothing wrong, so it isn't named.
    assert.doesNotMatch(JSON.stringify(trouble(code)), /Grace/);
  }
});

test('amounts the server refuses keep their own words', () => {
  assert.equal(
    giveTrouble('GIVING_AMOUNT_TOO_SMALL', page()).words,
    'The smallest gift is ₦2,000.',
  );
  assert.equal(
    giveTrouble('GIVING_AMOUNT_TOO_LARGE', page()).words,
    'The largest gift is ₦500,000.',
  );
  for (const code of ['GIVING_AMOUNT_TOO_SMALL', 'GIVING_TOTAL_CHANGED'])
    assert.equal(giveTrouble(code, page()).next, 'change', code);
});

test('no answer names the payment partner', () => {
  for (const code of ['NETWORK', 'GIVING_NOT_OPEN', 'PROVIDER_UNAVAILABLE', ''])
    assert.doesNotMatch(
      JSON.stringify(giveTrouble(code, page())),
      /bachs|paystack|flutterwave|monnify/i,
    );
});

test('trying the same gift again is the same gift; a changed one is a new gift', () => {
  let made = 0;
  const make = () => `key-${++made}`;
  const body = { organisation: 'grace', amountMinor: '500000' };
  const first = giftKey(null, body, make);
  assert.equal(first.key, 'key-1');
  assert.equal(giftKey(first, { ...body }, make).key, 'key-1');
  const other = giftKey(first, { ...body, amountMinor: '700000' }, make);
  assert.equal(other.key, 'key-2');
  assert.equal(made, 2);
});

const RECEIPT = {
  reference: 'TMG-7F3A-9C21',
  organisation: { name: 'Bright Steps', slug: 'bright-steps', logoPath: null },
  branch: null,
  category: 'School fees',
  amountMinor: '500000',
  createdAt: '2026-12-27T09:42:00.000Z',
  status: 'pending',
  paidVia: 'Paid via TipMe for Bright Steps',
};
const NOW = { stopped: false, online: true };
const said = (status, now = NOW) => giftWords({ ...RECEIPT, status }, now);

test('a gift says it is done only once the server has read it back', () => {
  assert.deepEqual(said('pending'), {
    title: 'Checking your gift',
    words: 'This usually takes a moment. You don’t need to give again.',
  });
  assert.deepEqual(said('successful'), {
    title: 'Thank you for giving to Bright Steps',
    words: null,
  });
  assert.equal(said('failed').title, 'This gift didn’t go through');
  assert.equal(
    said('refunded').words,
    'Your gift to Bright Steps was returned to you.',
  );
});

test('a gift taking too long, or seen offline, says so without a claim', () => {
  assert.deepEqual(said('pending', { stopped: true, online: true }), {
    title: 'Still checking',
    words:
      'This is taking longer than usual. Keep your receipt link and check back later.',
  });
  assert.equal(
    said('pending', { stopped: true, online: false }).words,
    'We’ll carry on when you’re back online.',
  );
  // What is settled stays settled, whatever the connection does.
  assert.equal(
    said('successful', { stopped: true, online: false }).words,
    null,
  );
});
