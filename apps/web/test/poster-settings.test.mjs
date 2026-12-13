import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  POSTER_SETTINGS_SECTIONS,
  closeAccountHold,
  sectionForHash,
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
