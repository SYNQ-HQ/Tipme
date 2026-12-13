import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  POSTER_SETTINGS_SECTIONS,
  businessCardAction,
  closeAccountHold,
  closeAccountStage,
  planIncludes,
  planNotices,
  planTiles,
  sectionForHash,
  sectionTitle,
} from '../src/lib/poster-settings.ts';

// The poster Settings (SCREENS.md §8): one section at a time, picked by the URL's hash, and the
// close-account sheet's money guard.

test('the seven sections, in the order of today’s Settings', () => {
  assert.deepEqual(
    POSTER_SETTINGS_SECTIONS.map((s) => s.id),
    ['page', 'yours', 'paid', 'notifications', 'security', 'plan', 'data'],
  );
  assert.deepEqual(
    POSTER_SETTINGS_SECTIONS.map((s) => s.title),
    [
      'My page',
      'Make it yours',
      'Getting paid',
      'Notifications',
      'Sign-in and security',
      'Plan',
      'Your data and page',
    ],
  );
});

test('sectionForHash: a section’s own hash opens it', () => {
  for (const { id } of POSTER_SETTINGS_SECTIONS)
    assert.equal(sectionForHash(`#${id}`), id);
});

test('sectionForHash: a link to one part opens the section that holds it', () => {
  const parts = {
    'page-studio': 'page',
    photo: 'page',
    handle: 'page',
    links: 'page',
    'tip-amounts': 'page',
    cover: 'page',
    thanks: 'yours',
    'already-yours': 'yours',
    payments: 'paid',
    'get-paid': 'paid',
    emails: 'notifications',
    popups: 'notifications',
    contact: 'security',
    recovery: 'security',
    pro: 'plan',
  };
  for (const [part, section] of Object.entries(parts))
    assert.equal(sectionForHash(`#${part}`), section, part);
});

test('sectionForHash: no hash or an unknown one opens My page', () => {
  assert.equal(sectionForHash(''), 'page');
  assert.equal(sectionForHash('#'), 'page');
  assert.equal(sectionForHash('#nothing-here'), 'page');
});

const zero = {
  availableMinor: '0',
  confirmingMinor: '0',
  keptMinor: '0',
  onItsWayMinor: '0',
  refundHeldMinor: '0',
};

test('closeAccountHold: no money held means the account can be closed', () => {
  assert.equal(closeAccountHold(zero), null);
});

test('closeAccountHold: money in the balance must be withdrawn first, with its amount', () => {
  assert.deepEqual(closeAccountHold({ ...zero, availableMinor: '19980000' }), {
    kind: 'withdraw',
    minor: 19980000n,
  });
  // Withdraw wins even when more is still being checked.
  assert.deepEqual(
    closeAccountHold({
      ...zero,
      availableMinor: '500',
      confirmingMinor: '700',
    }),
    { kind: 'withdraw', minor: 500n },
  );
});

test('closeAccountHold: money still confirming, kept, on its way or held waits (the server’s guard)', () => {
  for (const key of [
    'confirmingMinor',
    'keptMinor',
    'onItsWayMinor',
    'refundHeldMinor',
  ])
    assert.deepEqual(closeAccountHold({ ...zero, [key]: '1' }), {
      kind: 'waiting',
    });
});

test('closeAccountHold: a debt (below zero) does not hold the account, as on the server', () => {
  assert.equal(closeAccountHold({ ...zero, availableMinor: '-2500' }), null);
});

test('closeAccountHold: an unread balance leaves the decision to the server', () => {
  assert.equal(closeAccountHold(null), null);
});

test('sectionTitle: the nav’s words for a section, for the polite announcement', () => {
  assert.equal(sectionTitle('plan'), 'Plan');
  assert.equal(sectionTitle('security'), 'Sign-in and security');
});

test('closeAccountStage: fails closed: no delete form while the balance is read or unreadable', () => {
  assert.deepEqual(closeAccountStage('reading'), { kind: 'reading' });
  assert.deepEqual(closeAccountStage('failed'), { kind: 'failed' });
});

test('closeAccountStage: a read balance decides as closeAccountHold does', () => {
  assert.deepEqual(closeAccountStage(zero), { kind: 'form' });
  assert.deepEqual(closeAccountStage({ ...zero, availableMinor: '700' }), {
    kind: 'withdraw',
    minor: 700n,
  });
  assert.deepEqual(closeAccountStage({ ...zero, keptMinor: '1' }), {
    kind: 'waiting',
  });
});

const fees = { state: 'read', fees: { freePercent: 5, proPercent: 3 } };
const freePage = {
  onPro: false,
  priceMinor: '300000',
  paidUntil: null,
  canBuy: true,
  billingOn: true,
  paidMonth: false,
  following: false,
  openPending: false,
  fees,
};

test('planTiles: Free is current on a Free page; Pro offers today’s purchase at the server’s price', () => {
  const [free, pro] = planTiles(freePage);
  assert.deepEqual(free, {
    id: 'free',
    current: true,
    priceMinor: '0',
    oldPriceMinor: null,
    priceDrop: false,
    feePercent: 5,
    until: null,
    action: null,
  });
  assert.deepEqual(pro, {
    id: 'pro',
    current: false,
    priceMinor: '300000',
    oldPriceMinor: null,
    priceDrop: false,
    feePercent: 3,
    until: null,
    action: 'buy',
  });
});

test('planTiles: with no old price stored, nothing is struck and there is no tag', () => {
  for (const input of [
    freePage,
    { ...freePage, oldPriceMinor: null },
    { ...freePage, oldPriceMinor: undefined },
  ]) {
    const [free, pro] = planTiles(input);
    assert.equal(free.oldPriceMinor, null);
    assert.equal(pro.oldPriceMinor, null);
    assert.equal(pro.priceDrop, false);
  }
  const [, pro] = planTiles({ ...freePage, priceMinor: null, canBuy: false });
  assert.equal(pro.priceMinor, null);
});

test('planTiles: an old price above the live price is struck on the Pro tile with the Price drop tag', () => {
  const [free, pro] = planTiles({ ...freePage, oldPriceMinor: '500000' });
  assert.equal(pro.priceMinor, '300000');
  assert.equal(pro.oldPriceMinor, '500000');
  assert.equal(pro.priceDrop, true);
  assert.equal(free.oldPriceMinor, null);
  assert.equal(free.priceDrop, false);
});

test('planTiles: an old price that is not higher than the live price, or is not a number, shows nothing', () => {
  for (const old of ['300000', '299999', '0', '', 'abc', '5e5', '-1']) {
    const [, pro] = planTiles({ ...freePage, oldPriceMinor: old });
    assert.equal(pro.oldPriceMinor, null, old);
    assert.equal(pro.priceDrop, false, old);
  }
  // No live price read: nothing to compare with, nothing struck.
  const [, none] = planTiles({
    ...freePage,
    priceMinor: null,
    oldPriceMinor: '500000',
  });
  assert.equal(none.oldPriceMinor, null);
  assert.equal(none.priceDrop, false);
});

test('planTiles: on Pro, Pro is current with its paid-until date; a paid month offers the next one', () => {
  const [free, pro] = planTiles({
    ...freePage,
    onPro: true,
    paidUntil: '2027-01-02T00:00:00.000Z',
    paidMonth: true,
    canBuy: true,
  });
  assert.equal(free.current, false);
  assert.equal(free.action, null);
  assert.equal(pro.current, true);
  assert.equal(pro.until, '2027-01-02T00:00:00.000Z');
  // Today's "Pay for next month": the old Pro card's button, now on the Pro tile.
  assert.equal(pro.action, 'next');
  // Next month already paid (or the team turned Pro on): nothing to buy.
  assert.equal(
    planTiles({ ...freePage, onPro: true, paidMonth: true, canBuy: false })[1]
      .action,
    null,
  );
});

test('planTiles: a Free page whose month ended pays for the next month, as today', () => {
  assert.equal(planTiles({ ...freePage, paidMonth: true })[1].action, 'next');
});

test('planTiles: buying closed means asking for Pro; an unread plan offers nothing yet', () => {
  assert.equal(
    planTiles({ ...freePage, canBuy: false, billingOn: false })[1].action,
    'ask',
  );
  assert.equal(
    planTiles({ ...freePage, canBuy: false, billingOn: null })[1].action,
    null,
  );
  // On Pro, nobody is asked to ask for it.
  assert.equal(
    planTiles({ ...freePage, onPro: true, canBuy: false, billingOn: false })[1]
      .action,
    null,
  );
});

test('planTiles: no buying while a payment is being confirmed or one is started', () => {
  assert.equal(planTiles({ ...freePage, following: true })[1].action, null);
  assert.equal(planTiles({ ...freePage, openPending: true })[1].action, null);
});

test('planTiles: fees only as read; never a guessed percentage', () => {
  for (const state of [{ state: 'reading' }, { state: 'failed' }]) {
    const [free, pro] = planTiles({ ...freePage, fees: state });
    assert.equal(free.feePercent, null);
    assert.equal(pro.feePercent, null);
  }
});

test('businessCardAction: hidden while business is off; apply with none, open with one', () => {
  assert.equal(businessCardAction(null), null);
  assert.equal(businessCardAction({ manages: [] }), 'apply');
  assert.equal(businessCardAction({ manages: [{}] }), 'open');
});

test('planIncludes: the reference’s bullets, from today’s product only, the minimum tip passed in', () => {
  const lines = planIncludes('₦2,000');
  assert.deepEqual(lines.free, [
    'Your own username, link and QR code',
    'Tips from ₦2,000',
    'Withdraw to your bank',
  ]);
  assert.deepEqual(lines.pro, [
    'Set your own minimum tip',
    'Make your page yours',
    'Lots of QR code styles',
    'More charts and insights',
  ]);
  // The minimum is whatever the caller reads, never a number written here.
  assert.equal(planIncludes('₦1,500').free[1], 'Tips from ₦1,500');
  for (const line of [...lines.free, ...lines.pro])
    assert.doesNotMatch(line, /handle|%|a month/);
});

const quiet = {
  hasPlan: true,
  loadFailed: false,
  followed: null,
  graceEndsAt: null,
  openPending: false,
  renewOff: null,
  renewOn: false,
};

test('planNotices: nothing to say on a settled plan', () => {
  assert.deepEqual(planNotices(quiet), []);
});

test('planNotices: every notice of the old Pro card, in its order', () => {
  assert.deepEqual(
    planNotices({
      ...quiet,
      renewOff: 'done',
      graceEndsAt: '2027-01-05T00:00:00.000Z',
      followed: { kind: 'confirming', balance: false },
    }),
    ['renew-off', 'grace', 'confirming'],
  );
  assert.deepEqual(planNotices({ ...quiet, renewOff: 'failed' }), [
    'renew-still-on',
  ]);
  // Auto-renew back on (another tab): the "off" notice goes.
  assert.deepEqual(
    planNotices({ ...quiet, renewOff: 'done', renewOn: true }),
    [],
  );
});

test('planNotices: a return from the checkout, each outcome', () => {
  const kinds = {
    confirming: 'confirming',
    paid: 'paid',
    failed: 'failed',
    expired: 'expired',
    review: 'review',
    'gave-up': 'gave-up',
  };
  for (const [kind, id] of Object.entries(kinds))
    assert.deepEqual(planNotices({ ...quiet, followed: { kind } }), [id]);
  assert.deepEqual(
    planNotices({ ...quiet, followed: { kind: 'confirming', balance: true } }),
    ['confirming-balance'],
  );
});

test('planNotices: an unread plan, and a payment started but not finished', () => {
  assert.deepEqual(
    planNotices({ ...quiet, hasPlan: false, loadFailed: true }),
    ['load-failed'],
  );
  // A failed re-read keeps the plan already shown: no error.
  assert.deepEqual(planNotices({ ...quiet, loadFailed: true }), []);
  assert.deepEqual(planNotices({ ...quiet, openPending: true }), ['open']);
  assert.deepEqual(
    planNotices({ ...quiet, hasPlan: false, openPending: true }),
    [],
  );
});
