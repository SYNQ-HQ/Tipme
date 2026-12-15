import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createOnce,
  heading,
  keepPercent,
  payLabel,
  resetsBusyOnPageshow,
  priceView,
  proStatus,
  proUnlocks,
  savingsLine,
  turnedPro,
} from '../src/lib/poster-pro.ts';

// The poster Pro (dashboard poster remake, SCREENS §14): what the screen says, from what today's
// /pro page and Settings plan read. Nothing here knows a price or a fee: they come in as arguments.

const day = (iso) => iso.slice(0, 10);

test('keepPercent: what is kept is 100 minus the live rate, never a coded 95 or 97', () => {
  assert.equal(keepPercent(3), 97);
  assert.equal(keepPercent(5), 95);
  assert.equal(keepPercent(2.5), 97.5);
  assert.equal(keepPercent(4.1), 95.9);
});

test('priceView: loading, unconfirmed (none or failed) and a price, from the price read alone', () => {
  assert.deepEqual(priceView({ kind: 'loading' }, null), { kind: 'loading' });
  assert.deepEqual(priceView({ kind: 'none' }, null), {
    kind: 'unconfirmed',
    why: 'none',
  });
  assert.deepEqual(priceView({ kind: 'error' }, null), {
    kind: 'unconfirmed',
    why: 'error',
  });
  const price = { amountMinor: '300000', billingOn: true };
  assert.deepEqual(priceView({ kind: 'price', price }, null), {
    kind: 'price',
    amountMinor: '300000',
    canBuy: true,
  });
});

test('priceView: no struck price on this screen, even when staff set an old price', () => {
  // The reference's #/pro shows the price alone; the old price belongs to Settings > Plan's Pro tile.
  assert.deepEqual(
    priceView(
      {
        kind: 'price',
        price: {
          amountMinor: '300000',
          billingOn: true,
          oldAmountMinor: '500000',
        },
      },
      null,
    ),
    { kind: 'price', amountMinor: '300000', canBuy: true },
  );
});

test('savingsLine: the server’s number, Pro or Free words, nothing when missing or zero', () => {
  const savings = (amountMinor) => ({
    amountMinor,
    currency: 'NGN',
    from: '2026-09-21',
    to: '2026-12-13',
    counted: 4,
    leftOut: 0,
  });
  assert.deepEqual(savingsLine({ plan: 'pro', savings: savings('1618500') }), {
    before: 'Pro has kept ',
    amount: '₦16,185 more',
    after: ' for you in the last 12 weeks.',
  });
  assert.deepEqual(savingsLine({ plan: 'free', savings: savings('469100') }), {
    before: 'On Pro you’d have kept ',
    amount: '₦4,691 more',
    after: ' in the last 12 weeks.',
  });
  // Kobo are shown as they are, never rounded up.
  assert.equal(
    savingsLine({ plan: 'free', savings: savings('4691') }).amount,
    '₦46.91 more',
  );
  assert.equal(savingsLine(null), null);
  assert.equal(savingsLine({ plan: 'pro', savings: null }), null);
  assert.equal(savingsLine({ plan: 'pro', savings: undefined }), null);
  assert.equal(savingsLine({ plan: 'pro', savings: savings('0') }), null);
  assert.equal(savingsLine({ plan: 'pro', savings: savings('-5') }), null);
  assert.equal(savingsLine({ plan: 'pro', savings: savings('1e3') }), null);
});

test('priceView: buying needs both the public switch and this page’s own', () => {
  const on = { amountMinor: '300000', billingOn: true };
  const off = { amountMinor: '300000', billingOn: false };
  assert.equal(priceView({ kind: 'price', price: on }, true).canBuy, true);
  assert.equal(priceView({ kind: 'price', price: on }, false).canBuy, false);
  assert.equal(priceView({ kind: 'price', price: off }, true).canBuy, false);
});

test('proUnlocks: only what the /pro page lists, with the live fee and no stamp for an unread fee', () => {
  const read = proUnlocks({ freePercent: 5, proPercent: 3 });
  assert.deepEqual(
    read.map((u) => u.title),
    [
      'Keep 97%',
      'Your own minimum',
      'Every page style',
      'Every QR style',
      'Earnings analytics',
      'Answered first',
    ],
  );
  assert.equal(read[0].line, 'of every tip, not 95%');
  // Owner, 13 Dec 2026: Page Studio is free (4 styles), so the reference's "Page Studio" stamp
  // names what Pro adds there: every style, and the animated covers.
  assert.equal(read[2].line, 'and animated covers');
  const unread = proUnlocks(null);
  assert.equal(unread.length, 5);
  assert.ok(!unread.some((u) => /^Keep/.test(u.title)));
  const changed = proUnlocks({ freePercent: 6, proPercent: 2.5 });
  assert.equal(changed[0].title, 'Keep 97.5%');
  assert.equal(changed[0].line, 'of every tip, not 94%');
});

test('proStatus: free, paid until a date, turned on by staff, and the grace days', () => {
  const free = proStatus({ plan: 'free' }, false, day);
  assert.equal(free.onPro, false);
  const paid = proStatus(
    {
      plan: 'pro',
      source: 'paid',
      current: {
        endsAt: '2026-12-30T00:00:00Z',
        graceEndsAt: '2027-01-02T00:00:00Z',
      },
      next: null,
    },
    false,
    day,
  );
  assert.equal(paid.onPro, true);
  assert.equal(paid.line, 'Paid until 2026-12-30.');
  const next = proStatus(
    {
      plan: 'pro',
      source: 'paid',
      current: {
        endsAt: '2026-12-30T00:00:00Z',
        graceEndsAt: '2027-01-02T00:00:00Z',
      },
      next: { endsAt: '2027-01-30T00:00:00Z' },
    },
    false,
    day,
  );
  assert.equal(next.next, 'Next month is paid: Pro until 2027-01-30.');
  const staff = proStatus(
    { plan: 'pro', source: 'staff', current: null, next: null },
    false,
    day,
  );
  assert.equal(staff.line, 'Turned on by the TipMe team.');
  const grace = proStatus(
    {
      plan: 'pro',
      source: 'paid',
      current: {
        endsAt: '2026-12-30T00:00:00Z',
        graceEndsAt: '2027-01-02T00:00:00Z',
      },
      next: null,
    },
    true,
    day,
  );
  assert.equal(grace.line, '');
  assert.equal(
    grace.grace,
    'Pay by 2027-01-02 to keep Pro. After that your page goes back to Free; nothing is deleted.',
  );
});

test('turnedPro: the moment is only when the API moves from not Pro to Pro', () => {
  assert.equal(turnedPro(null, 'pro'), false);
  assert.equal(turnedPro('free', 'free'), false);
  assert.equal(turnedPro('pro', 'pro'), false);
  assert.equal(turnedPro('free', 'pro'), true);
  assert.equal(turnedPro('pro', 'free'), false);
});

test('createOnce: a second enter before leave is refused, so two events in one frame send one request', () => {
  const once = createOnce();
  assert.equal(once.enter(), true);
  assert.equal(once.enter(), false);
  once.leave();
  assert.equal(once.enter(), true);
});

test('resetsBusyOnPageshow: only a page shown again from the back/forward cache frees the key', () => {
  assert.equal(resetsBusyOnPageshow({ persisted: true }), true);
  assert.equal(resetsBusyOnPageshow({ persisted: false }), false);
});

test('heading: neutral "TipMe Pro" until the plan is known; the pitch only for a known Free plan', () => {
  assert.equal(heading({ planKnown: false, onPro: false }), 'TipMe Pro');
  assert.equal(heading({ planKnown: true, onPro: true }), 'You\u2019re Pro.');
  assert.equal(
    heading({ planKnown: true, onPro: false }),
    'Keep more of every tip.',
  );
});

test('payLabel: Get Pro for Free, Pay to keep Pro in the days to pay, next month only when paid ahead', () => {
  assert.equal(payLabel({ onPro: false, grace: false }), 'Get Pro');
  assert.equal(payLabel({ onPro: true, grace: true }), 'Pay to keep Pro');
  assert.equal(payLabel({ onPro: true, grace: false }), 'Pay for next month');
});
