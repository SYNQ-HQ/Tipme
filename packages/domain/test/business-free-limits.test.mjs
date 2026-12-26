import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUSINESS_LIMITS,
  FREE_CHOICE_CHANGE_DAYS,
  FREE_LIMIT_NOTICE_DAYS,
  freeChoiceChange,
  freeChoiceOpensAt,
  freeLimitSeats,
  freeLimitStart,
} from '../dist/index.js';

// Business Free's limits once Business Pro has ended (owner, 24 Dec 2026).
const day = (n) => new Date(Date.UTC(2026, 0, n));
const place = (id, n) => ({ id, createdAt: day(n) });
const member = (memberId, locationId, n, more = {}) => ({
  memberId,
  profileId: `p-${memberId}`,
  locationId,
  joinedAt: day(n),
  owner: false,
  ...more,
});
const places = [place('new', 9), place('old', 1), place('empty', 0)];
const members = [
  member('e', 'old', 5),
  member('d', 'old', 4),
  member('c', 'old', 3),
  member('b', 'old', 2),
  member('z', 'new', 1),
];

test('the numbers', () => {
  assert.equal(FREE_LIMIT_NOTICE_DAYS, 7);
  assert.equal(FREE_CHOICE_CHANGE_DAYS, 30);
});

test('with no choice: the oldest open place that has staff, and its earliest three', () => {
  assert.deepEqual(freeLimitSeats({ places, members, choice: null }), {
    overLimit: true,
    locationId: 'old',
    memberIds: ['b', 'c', 'd'],
    byOwner: false,
    pausedLocationIds: ['empty', 'new'],
    pausedMemberIds: ['e', 'z'],
  });
});

test('the owner’s choice wins, with fewer people too', () => {
  const seats = freeLimitSeats({
    places,
    members,
    choice: { locationId: 'old', memberIds: ['e', 'b'] },
  });
  assert.equal(seats.byOwner, true);
  assert.deepEqual(seats.memberIds, ['b', 'e']);
  assert.deepEqual(seats.pausedMemberIds, ['c', 'd', 'z']);
});

test('an owner on the team takes no seat and keeps tips at the chosen place only', () => {
  const seats = freeLimitSeats({
    places,
    members: [
      member('o', 'old', 0, { owner: true, profileId: 'boss' }),
      member('o2', 'new', 0, { owner: true, profileId: 'boss' }),
      ...members,
    ],
    choice: null,
  });
  assert.deepEqual(seats.memberIds, ['b', 'c', 'd']);
  assert.deepEqual(seats.pausedMemberIds, ['e', 'o2', 'z']);
});

test('an owner’s own place doesn’t count as one with staff, unless there is no other', () => {
  const boss = member('o', 'empty', 0, { owner: true });
  assert.equal(
    freeLimitSeats({ places, members: [boss, ...members], choice: null })
      .locationId,
    'old',
  );
  const only = freeLimitSeats({ places, members: [boss], choice: null });
  assert.equal(only.locationId, 'empty');
  assert.deepEqual(only.pausedMemberIds, []);
});

test('a business inside Business Free’s limits pauses nobody, whatever was chosen', () => {
  const three = members.slice(1, 4);
  const seats = freeLimitSeats({
    places: [place('old', 1)],
    members: three,
    choice: { locationId: 'old', memberIds: ['b'] },
  });
  assert.equal(seats.overLimit, false);
  assert.deepEqual(seats.pausedMemberIds, []);
  assert.deepEqual(seats.pausedLocationIds, []);
  assert.deepEqual(seats.memberIds, ['b', 'c', 'd']);
});

test('one person at two places is one person', () => {
  const seats = freeLimitSeats({
    places: [place('old', 1), place('new', 2)],
    members: [
      member('b', 'old', 1, { profileId: 'same' }),
      member('b2', 'new', 1, { profileId: 'same' }),
    ],
    choice: null,
  });
  // Two places is over the limit: the same person is kept at one and paused at the other.
  assert.deepEqual(seats.memberIds, ['b']);
  assert.deepEqual(seats.pausedMemberIds, ['b2']);
});

test('a chosen person who left leaves the seat empty; a choice that names nobody any more is no choice', () => {
  const left = freeLimitSeats({
    places,
    members,
    choice: { locationId: 'old', memberIds: ['gone', 'e'] },
  });
  assert.deepEqual(left.memberIds, ['e']);
  for (const choice of [
    { locationId: 'closed', memberIds: ['e'] },
    { locationId: 'old', memberIds: ['gone'] },
  ]) {
    const seats = freeLimitSeats({ places, members, choice });
    assert.equal(seats.byOwner, false);
    assert.deepEqual(seats.memberIds, ['b', 'c', 'd']);
  }
});

test('never more seats than Business Free has', () => {
  const seats = freeLimitSeats({
    places,
    members,
    choice: { locationId: 'old', memberIds: ['b', 'c', 'd', 'e'] },
  });
  assert.equal(seats.memberIds.length, BUSINESS_LIMITS.free.staff);
});

test('what counts as a change of the choice', () => {
  const saved = { locationId: 'old', memberIds: ['b', 'c', 'd'] };
  const kind = (choice, next, team = members, open = places) =>
    freeChoiceChange({ places: open, members: team, choice, next });
  assert.equal(kind(saved, { ...saved, memberIds: ['d', 'c', 'b'] }), 'same');
  assert.equal(kind(saved, { ...saved, memberIds: ['b', 'c', 'e'] }), 'change');
  assert.equal(kind(saved, { ...saved, memberIds: ['b', 'c'] }), 'change');
  assert.equal(kind(saved, { locationId: 'new', memberIds: ['z'] }), 'change');
  // d left: the empty seat is filled without using the change, but nobody else may move.
  const team = members.filter((m) => m.memberId !== 'd');
  assert.equal(
    kind(saved, { ...saved, memberIds: ['b', 'c', 'e'] }, team),
    'fill',
  );
  assert.equal(
    kind(saved, { ...saved, memberIds: ['b', 'e'] }, team),
    'change',
  );
  // The chosen place closed: choosing again is free.
  assert.equal(
    kind(
      { locationId: 'closed', memberIds: ['b'] },
      { locationId: 'new', memberIds: ['z'] },
    ),
    'fill',
  );
  // Never chosen: measured against who has been taking tips.
  assert.equal(kind(null, saved), 'same');
  assert.equal(kind(null, { ...saved, memberIds: ['b', 'c', 'e'] }), 'change');
});

test('a choice whose people have all gone, at a place with no staff left, is filled anywhere', () => {
  const saved = { locationId: 'new', memberIds: ['z'] };
  const next = { locationId: 'old', memberIds: ['b', 'c', 'd'] };
  const kind = (choice, team) =>
    freeChoiceChange({ places, members: team, choice, next });
  const zLeft = members.filter((m) => m.memberId !== 'z');
  assert.equal(kind(saved, zLeft), 'fill');
  // An owner on the team there takes no seat: still nobody the choice names.
  const owner = member('o', 'new', 1, { owner: true });
  assert.equal(kind(saved, [...zLeft, owner]), 'fill');
  // Staff they could pick are still there: going elsewhere moves the choice.
  assert.equal(kind(saved, [...zLeft, member('y', 'new', 2)]), 'change');
  // A place chosen for its owners alone still stands while one is there.
  const ownersOnly = { locationId: 'new', memberIds: [] };
  assert.equal(kind(ownersOnly, [...zLeft, owner]), 'change');
  assert.equal(kind(ownersOnly, zLeft), 'fill');
});

test('the choice opens again 30 days after the last change', () => {
  assert.equal(freeChoiceOpensAt(null, day(1)), null);
  assert.deepEqual(freeChoiceOpensAt(day(1), day(30)), day(31));
  assert.equal(freeChoiceOpensAt(day(1), day(31)), null);
});

test('the limit starts when the grace days end, or a week later when that is too soon to be fair', () => {
  assert.deepEqual(freeLimitStart(day(10), day(3)), day(10));
  assert.deepEqual(freeLimitStart(day(10), day(7)), day(10));
  assert.deepEqual(freeLimitStart(day(10), day(9)), day(17));
});
