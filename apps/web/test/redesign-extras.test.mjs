import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawsRedesign, isRebuilt } from '../src/lib/dashboard-redesign.ts';
import {
  lengthWords,
  newsDay,
  referredLines,
  referredName,
  squeezeWords,
} from '../src/lib/redesign-extras.ts';

// The redesigned Referrals, lost pages, Help and What's new (batch 4, approved 24 Dec 2026).

const person = (extra = {}) => ({
  name: 'ada_bakes',
  kind: 'person',
  stage: 'signed_up',
  signedUpAt: '2026-12-09T10:00:00Z',
  pageLiveAt: null,
  firstTipAt: null,
  qualifiedAt: null,
  ...extra,
});

test('Referrals is rebuilt', () => {
  assert.equal(isRebuilt('/dashboard/referrals'), true);
  assert.equal(isRebuilt('/dashboard/referrals/other'), false);
});

test('an unknown address is drawn new only with the switch on and a page of one’s own', () => {
  const draws = (extra) =>
    drawsRedesign({
      on: true,
      pathname: '/dashboard/nothing',
      hasPage: true,
      lost: true,
      ...extra,
    });
  assert.equal(draws({}), true);
  assert.equal(draws({ on: false }), false);
  assert.equal(draws({ hasPage: false }), false);
  assert.equal(draws({ lost: false }), false);
});

test('a person is named by their handle, a business by its name, and neither is made up', () => {
  assert.equal(referredName(person()), '@ada_bakes');
  assert.equal(
    referredName(person({ kind: 'business', name: 'Kufre Grill House' })),
    'Kufre Grill House',
  );
  assert.equal(referredName(person({ name: null })), 'No page yet');
});

test('a person’s row says the furthest stage first and keeps every earlier date', () => {
  assert.deepEqual(referredLines(person()), {
    now: 'Person. Signed up, 9 Dec 2026',
    before: '',
  });
  assert.deepEqual(
    referredLines(
      person({
        kind: 'business',
        pageLiveAt: '2026-12-11T10:00:00Z',
        firstTipAt: '2026-12-18T10:00:00Z',
      }),
    ),
    {
      now: 'Business. Got their first tip, 18 Dec 2026',
      before: 'Page live, 11 Dec 2026. Signed up, 9 Dec 2026',
    },
  );
});

test('the heart counts its squeezes', () => {
  assert.equal(squeezeWords(0), '');
  assert.equal(squeezeWords(1), 'That tickles.');
  assert.equal(squeezeWords(2), '2 squeezes');
  assert.equal(squeezeWords(10), '10 squeezes. You have a good heart.');
  assert.equal(squeezeWords(11), '11 squeezes');
});

test('Help and What’s new are rebuilt', () => {
  assert.equal(isRebuilt('/dashboard/help'), true);
  assert.equal(isRebuilt('/dashboard/whats-new'), true);
  assert.equal(isRebuilt('/dashboard/help/other'), false);
});

test('a message’s length is said only near its limit', () => {
  assert.deepEqual(lengthWords(1600, 2000), { words: '', over: false });
  assert.deepEqual(lengthWords(1601, 2000), {
    words: '1,601 of 2,000.',
    over: false,
  });
  assert.deepEqual(lengthWords(2014, 2000), {
    words: '2,014 of 2,000.',
    over: true,
  });
});

test('an update’s day is Today in Lagos, and names the year only when it isn’t this one', () => {
  // 00:30 on the 24th in Lagos, still the 23rd in London.
  const now = new Date('2026-12-23T23:30:00Z');
  assert.equal(newsDay('2026-12-24', now), 'Today');
  assert.equal(newsDay('2026-12-18', now), '18 December');
  assert.equal(newsDay('2025-12-18', now), '18 December 2025');
});
