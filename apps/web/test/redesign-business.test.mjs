import assert from 'node:assert/strict';
import test from 'node:test';
import {
  busiestLine,
  freeChoiceProblem,
  freeLine,
  freeNotice,
  hubLines,
  partOf,
  partsFor,
  pickLine,
  shareLine,
  startingPick,
  togglePick,
} from '../src/lib/redesign-business.ts';

const free = (over = {}) => ({
  applies: true,
  startsAt: '2026-12-20T09:00:00.000Z',
  overLimit: true,
  staffLimit: 3,
  locationLimit: 1,
  chosen: false,
  locationId: 'yaba',
  memberIds: ['a', 'b', 'c'],
  emptySeats: 0,
  pausedLocationIds: ['ikeja'],
  pausedMemberIds: ['d', 'e'],
  canChange: true,
  canChangeFrom: null,
  ...over,
});

test('every link that led to a section of today’s page opens the part that has it now', () => {
  for (const [hash, part] of Object.entries({
    '#plan': 'plan',
    '#people': 'team',
    '#managers': 'team',
    '#codes': 'places',
    '#locations': 'places',
    '#shares': 'share',
    '#money': 'money',
    '#business-bank': 'money',
    '#this-week': 'week',
    '#notes': 'week',
    '#on-today': 'today',
    '#details': 'details',
    '#team': 'team',
  }))
    assert.equal(partOf(hash), part, hash);
  assert.equal(partOf(''), null);
  assert.equal(partOf('#main'), null);
  // An object's own names are not parts.
  assert.equal(partOf('#constructor'), null);
});

test('money and the customers’ page are for owners; what Business Pro adds shows only where it is on', () => {
  const ids = (input) =>
    partsFor({ owner: true, plans: true, extras: true, ...input }).map(
      (part) => part.id,
    );
  assert.deepEqual(ids({}), [
    'week',
    'reports',
    'today',
    'team',
    'places',
    'look',
    'share',
    'money',
    'plan',
    'details',
  ]);
  assert.ok(!ids({ owner: false }).includes('money'));
  assert.ok(!ids({ owner: false }).includes('look'));
  assert.ok(!ids({ plans: false }).includes('plan'));
  assert.ok(!ids({ extras: false }).includes('reports'));
  assert.ok(!ids({ extras: false }).includes('look'));
  // The email's link.
  assert.equal(partOf('#reports'), 'reports');
});

test('the notice while Free’s limits are on says who is affected, never that anyone left', () => {
  assert.deepEqual(
    freeNotice({
      free: free(),
      staff: 5,
      lapsedAt: '2026-12-20T09:00:00.000Z',
      graceEndsAt: null,
    }),
    {
      title: 'Business Pro ended on 20 December 2026.',
      body: 'Free covers 3 staff at one place, so 2 of your 5 staff can’t take tips here now. Nobody has left your team.',
      kind: 'ended',
    },
  );
  assert.match(
    freeNotice({ free: free(), staff: null, lapsedAt: null, graceEndsAt: null })
      .body,
    /so 2 of your staff can’t/,
  );
  // Only a place is paused: nobody works there.
  assert.match(
    freeNotice({
      free: free({ pausedMemberIds: [] }),
      staff: 2,
      lapsedAt: null,
      graceEndsAt: null,
    }).body,
    /so 1 of your places can’t take tips now/,
  );
});

test('before the limit starts the notice gives the day, and in the days to pay it gives that', () => {
  const soon = free({ applies: false, startsAt: '2026-12-31T09:00:00.000Z' });
  assert.deepEqual(
    freeNotice({
      free: soon,
      staff: 5,
      lapsedAt: '2026-12-24T09:00:00.000Z',
      graceEndsAt: null,
    }),
    {
      title: 'Business Pro has ended.',
      body: 'From 31 December 2026, only 3 of your 5 staff can take tips here, at one place.',
      kind: 'soon',
    },
  );
  assert.deepEqual(
    freeNotice({
      free: soon,
      staff: 5,
      lapsedAt: null,
      graceEndsAt: '2026-12-30T09:00:00.000Z',
    }),
    {
      title: 'Your Business Pro month has ended.',
      body: 'Pay by 30 December 2026 to keep it. After that, only 3 of your 5 staff can take tips here, at one place.',
      kind: 'grace',
    },
  );
});

test('a business inside Free’s limits is told only about the month to pay', () => {
  assert.equal(
    freeNotice({
      free: free({ overLimit: false }),
      staff: 2,
      lapsedAt: '2026-12-20T09:00:00.000Z',
      graceEndsAt: null,
    }),
    null,
  );
  assert.equal(
    freeNotice({
      free: undefined,
      staff: 2,
      lapsedAt: null,
      graceEndsAt: '2026-12-30T09:00:00.000Z',
    }).body,
    'Pay by 30 December 2026 to keep it.',
  );
});

test('stopping: what Free would mean, only for a business over it', () => {
  assert.equal(
    freeLine(free({ applies: false }), 5),
    'After that, only 3 of your 5 staff can take tips here, at one place. Everyone stays on your team.',
  );
  assert.equal(freeLine(free({ overLimit: false }), 2), null);
  assert.equal(freeLine(undefined, 2), null);
});

const staff = [
  { memberId: 'a', locationId: 'yaba' },
  { memberId: 'b', locationId: 'yaba' },
  { memberId: 'c', locationId: 'yaba' },
  { memberId: 'x', locationId: 'yaba' },
  { memberId: 'd', locationId: 'ikeja' },
];

test('the picker opens on who takes tips now, and on the first people at another place', () => {
  assert.deepEqual(startingPick(free(), 'yaba', staff), ['a', 'b', 'c']);
  assert.deepEqual(startingPick(free(), 'ikeja', staff), ['d']);
  // Someone who has since left is not kept.
  assert.deepEqual(
    startingPick(free({ memberIds: ['gone', 'b'] }), 'yaba', staff),
    ['b'],
  );
});

test('no more than the limit can be picked', () => {
  assert.deepEqual(togglePick(['a', 'b'], 'c', 3), ['a', 'b', 'c']);
  assert.deepEqual(togglePick(['a', 'b', 'c'], 'd', 3), ['a', 'b', 'c']);
  assert.deepEqual(togglePick(['a', 'b', 'c'], 'b', 3), ['a', 'c']);
});

test('the picker says when the choice can change again', () => {
  assert.equal(
    pickLine(free({ canChange: false, canChangeFrom: '2027-01-24T08:00:00Z' })),
    'You can change this again on 24 January 2027. If someone leaves, you can fill their spot at once.',
  );
  assert.match(pickLine(free()), /about once a month/);
  assert.match(
    pickLine(free({ applies: false })),
    /starts only if Business Pro ends/,
  );
  assert.match(
    freeChoiceProblem('FREE_CHOICE_WAIT', '2027-01-24T08:00:00Z'),
    /24 January 2027/,
  );
  assert.match(freeChoiceProblem('NOPE'), /try again/i);
});

test('a share: what they keep, and a question only when they asked it', () => {
  const day = (iso) => `day ${iso}`;
  const row = (over) => ({ memberId: 'm', shownName: 'Ime', ...over });
  assert.deepEqual(shareLine(row({ state: 'no_change' }), 'Mama Put', day), {
    text: 'Keeps all their tips',
    tag: null,
  });
  assert.deepEqual(
    shareLine(row({ state: 'in_force', businessPercent: 10 }), 'Mama Put', day),
    { text: 'Keeps 90%, 10% to Mama Put', tag: null },
  );
  assert.deepEqual(
    shareLine(
      row({
        state: 'pending',
        proposedBy: 'business',
        businessPercent: 30,
        startsOn: '2027-01-01',
      }),
      'Mama Put',
      day,
    ),
    {
      text: 'You asked them to keep 70% from day 2027-01-01',
      tag: 'Waiting',
    },
  );
  assert.deepEqual(
    shareLine(
      row({
        state: 'pending',
        proposedBy: 'member',
        businessPercent: 5,
        startsOn: '2027-01-01',
      }),
      'Mama Put',
      day,
    ),
    { text: 'They suggest keeping 95%', tag: 'Answer' },
  );
});

test('the list on a phone says what is so now, and nothing it does not know', () => {
  const lines = hubLines({
    status: 'verified',
    free: undefined,
    members: [
      { onShift: true, memberId: 'a' },
      { onShift: false, memberId: 'b' },
    ],
    waiting: 2,
    tips: 24,
    places: ['Yaba', 'Ikeja'],
    suggested: 'Ime Udo',
    plan: 'pro',
  });
  assert.equal(lines.week, '24 tips');
  assert.equal(lines.today, '1 on now');
  assert.equal(lines.team, '2 staff, 2 waiting');
  assert.equal(lines.places, 'Yaba, Ikeja');
  assert.equal(lines.share, 'Ime Udo suggested a split');
  assert.equal(lines.plan, 'Business Pro');
  const unread = hubLines({
    status: 'pending',
    free: undefined,
    members: undefined,
    waiting: null,
    tips: null,
    places: ['Yaba'],
    suggested: null,
    plan: undefined,
  });
  assert.equal(unread.team, '');
  assert.equal(unread.today, 'Not open yet');
  assert.equal(unread.week, '');
  const paused = hubLines({
    status: 'verified',
    free: free(),
    members: [
      { onShift: true, memberId: 'a' },
      { onShift: false, memberId: 'd' },
    ],
    waiting: 0,
    tips: 0,
    places: ['Yaba', 'Ikeja'],
    suggested: null,
    plan: 'free',
  });
  assert.equal(paused.team, '3 taking tips, 2 paused');
  assert.equal(paused.week, 'No tips yet this week');
});

test('the busiest hours in full words', () => {
  assert.equal(
    busiestLine({ day: 5, fromHour: 13, toHour: 15 }),
    'Friday, 13:00 to 15:00',
  );
  assert.equal(
    busiestLine({ day: 0, fromHour: 22, toHour: 24 }),
    'Sunday, 22:00 to 00:00',
  );
});
