import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  POSTER_SETTINGS_SECTIONS,
  businessCardAction,
  closeAccountHold,
  closeAccountStage,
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
  fees,
};

test('planTiles: Free is current on a Free page; Pro offers today’s purchase at the server’s price', () => {
  const [free, pro] = planTiles(freePage);
  assert.deepEqual(free, {
    id: 'free',
    current: true,
    priceMinor: '0',
    feePercent: 5,
    until: null,
    action: null,
  });
  assert.deepEqual(pro, {
    id: 'pro',
    current: false,
    priceMinor: '300000',
    feePercent: 3,
    until: null,
    action: 'buy',
  });
});

test('planTiles: no "was" price anywhere, only the price the server sent', () => {
  for (const tile of planTiles(freePage))
    assert.deepEqual(Object.keys(tile).sort(), [
      'action',
      'current',
      'feePercent',
      'id',
      'priceMinor',
      'until',
    ]);
  const [, pro] = planTiles({ ...freePage, priceMinor: null, canBuy: false });
  assert.equal(pro.priceMinor, null);
});

test('planTiles: on Pro, Pro is current with its paid-until date and nothing to switch to', () => {
  const [free, pro] = planTiles({
    ...freePage,
    onPro: true,
    paidUntil: '2027-01-02T00:00:00.000Z',
    canBuy: true,
  });
  assert.equal(free.current, false);
  assert.equal(free.action, null);
  assert.equal(pro.current, true);
  assert.equal(pro.until, '2027-01-02T00:00:00.000Z');
  assert.equal(pro.action, null);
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
