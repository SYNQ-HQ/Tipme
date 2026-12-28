import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRebuilt } from '../src/lib/dashboard-redesign.ts';
import {
  inviteWords,
  noCodeWords,
  shareLines,
  shiftWords,
  shownLine,
  takesTips,
} from '../src/lib/redesign-work.ts';

// The redesigned Work (batch 4, approved 24 Dec 2026).

const at = (status = 'verified', extra = {}) => ({
  business: { id: 'b', name: 'Kufre Grill House', slug: 'kufre', status },
  location: { id: 'l', name: 'Surulere', slug: 'surulere' },
  ...extra,
});
const off = { on: false, since: null };

test('Work is rebuilt', () => {
  assert.equal(isRebuilt('/dashboard/work'), true);
  assert.equal(isRebuilt('/dashboard/work/other'), false);
});

test('a shift says since when, and that it ends by itself', () => {
  assert.equal(
    shiftWords(at(), { on: true, since: '09:12' }).title,
    'You’re on since 09:12',
  );
  assert.equal(shiftWords(at(), { on: true, since: null }).title, 'You’re on');
  assert.equal(shiftWords(at(), off).title, 'You’re not on right now');
  assert.match(shiftWords(at(), off).small, /after 14 hours/);
});

test('why no shift can start is said, and paused tips never name the plan', () => {
  assert.equal(shiftWords(at('pending'), off).title, 'Waiting for TipMe');
  assert.equal(
    shiftWords(at('suspended'), off).title,
    'This business is paused',
  );
  const paused = at('verified', { tipsPaused: true });
  assert.equal(takesTips(paused), false);
  const words = shiftWords(paused, off);
  assert.equal(words.title, 'Your tips are paused here');
  assert.match(words.small, /Your own page still takes tips/);
  for (const text of [words.title, words.small, noCodeWords(paused)])
    assert.doesNotMatch(text, /pro|plan|free|limit|pay/i);
});

test('an invitation says where and what yes means, for staff, managers and owners', () => {
  const invite = (extra) =>
    inviteWords({
      businessName: 'Mama Put',
      locationName: 'Yaba',
      verified: true,
      ...extra,
    });
  assert.equal(invite({ kind: 'staff' }).title, 'Mama Put, Yaba');
  assert.match(invite({ kind: 'staff' }).small, /your own balance/);
  assert.match(
    invite({ kind: 'manager', role: 'location_manager' }).small,
    /manage this place/,
  );
  const owner = inviteWords({
    businessName: 'Mama Put',
    kind: 'manager',
    role: 'owner',
    verified: true,
  });
  assert.equal(owner.title, 'Mama Put');
  assert.match(owner.small, /as an owner/);
});

test('the share says what is kept now, and what starts later', () => {
  const day = () => '1 January 2027';
  assert.deepEqual(shareLines([], day), ['You keep all your tips here']);
  assert.deepEqual(
    shareLines(
      [
        { state: 'in_force', youKeepPercent: 80 },
        { state: 'accepted', youKeepPercent: 70, startsOn: '2027-01-01' },
      ],
      day,
    ),
    [
      'You keep 80% of what you receive here',
      'From 1 January 2027 you keep 70%',
    ],
  );
  assert.deepEqual(
    shareLines([{ state: 'in_force', youKeepPercent: 100 }], day),
    ['You keep all your tips here'],
  );
});

test('how customers see someone: a photo is only named when there is one', () => {
  const at = (showPhoto) => ({ shownName: 'Bola', showPhoto });
  assert.equal(shownLine(at(true), true), 'Bola, with your photo');
  assert.equal(shownLine(at(true), false), 'Bola, no photo yet');
  assert.equal(shownLine(at(false), true), 'Bola, without your photo');
});
