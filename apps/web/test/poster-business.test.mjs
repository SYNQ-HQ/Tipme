import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isBusinessApplyPath,
  isBusinessHomePath,
  placeCards,
  placesChip,
  stampValue,
  staffRows,
  tentLines,
  weekAcross,
  weekFewerLine,
} from '../src/lib/poster-business.ts';

// The poster Business (the reference's #/business on the ink scene): its decisions as pure
// functions over what today's Business page already reads. No number is made up: the week is the
// locations' own tip counts, and a count under 3 stays "Fewer than 3".

test('isBusinessHomePath and isBusinessApplyPath: each poster draws on its own path only', () => {
  assert.equal(isBusinessHomePath('/dashboard/business'), true);
  assert.equal(isBusinessHomePath('/dashboard/business/'), true);
  assert.equal(isBusinessHomePath('/dashboard/business/apply'), false);
  assert.equal(isBusinessHomePath('/dashboard/tips'), false);
  assert.equal(isBusinessApplyPath('/dashboard/business/apply'), true);
  assert.equal(isBusinessApplyPath('/dashboard/business/apply/'), true);
  assert.equal(isBusinessApplyPath('/dashboard/business'), false);
  assert.equal(isBusinessApplyPath('/dashboard/business/codes/print'), false);
});

test('placesChip: the business and how many places, as the reference chip', () => {
  assert.equal(placesChip('Mama Put', 1), 'Mama Put · 1 location');
  assert.equal(placesChip('Mama Put', 3), 'Mama Put · 3 locations');
});

test('weekAcross: loading until every place has answered', () => {
  assert.deepEqual(
    weekAcross([
      { id: 'a', name: 'A', tips: { n: 4 } },
      { id: 'b', name: 'B', tips: undefined },
    ]),
    { state: 'loading' },
  );
});

test('weekAcross: a place that failed makes the week fail, never a partial total', () => {
  assert.deepEqual(
    weekAcross([
      { id: 'a', name: 'A', tips: { n: 4 } },
      { id: 'b', name: 'B', tips: null },
    ]),
    { state: 'failed' },
  );
});

test('weekAcross: adds the counts it may show, counts the places under 3, ranks most first', () => {
  assert.deepEqual(
    weekAcross([
      { id: 'a', name: 'A', tips: { n: 0 } },
      { id: 'b', name: 'B', tips: { fewerThan: 3 } },
      { id: 'c', name: 'C', tips: { n: 12 } },
      { id: 'd', name: 'D', tips: { n: 5 } },
    ]),
    {
      state: 'ready',
      total: 17,
      fewer: 1,
      places: [
        { id: 'c', name: 'C', tips: { n: 12 } },
        { id: 'd', name: 'D', tips: { n: 5 } },
        { id: 'b', name: 'B', tips: { fewerThan: 3 } },
        { id: 'a', name: 'A', tips: { n: 0 } },
      ],
    },
  );
});

test('weekAcross: ties keep the locations’ own order; no places is a ready 0', () => {
  const tied = weekAcross([
    { id: 'a', name: 'A', tips: { n: 3 } },
    { id: 'b', name: 'B', tips: { n: 3 } },
  ]);
  assert.deepEqual(tied.state === 'ready' && tied.places.map((p) => p.id), [
    'a',
    'b',
  ]);
  assert.deepEqual(weekAcross([]), {
    state: 'ready',
    total: 0,
    fewer: 0,
    places: [],
  });
});

test('stampValue: a count, or "Fewer than 3", never a number under 3', () => {
  assert.equal(stampValue({ n: 12 }), '12 tips');
  assert.equal(stampValue({ n: 0 }), '0 tips');
  assert.equal(stampValue({ fewerThan: 3 }), 'Fewer than 3');
});

test('weekFewerLine: says how many places are under 3, or nothing', () => {
  assert.equal(weekFewerLine(0), null);
  assert.equal(weekFewerLine(1), 'Plus fewer than 3 at 1 more place.');
  assert.equal(weekFewerLine(2), 'Plus fewer than 3 at each of 2 more places.');
});

const locations = [
  { id: 'l1', slug: 'vi', name: 'Victoria Island', address: '', closed: false },
  { id: 'l2', slug: 'lekki', name: 'Lekki', address: '', closed: true },
];

test('placeCards: each place links to its page; a code only where the server gave one', () => {
  assert.deepEqual(
    placeCards({
      businessSlug: 'yellow',
      locations,
      codes: { l1: '/b/yellow/vi?src=qr' },
      origin: 'https://usetipme.xyz',
    }),
    [
      {
        id: 'l1',
        name: 'Victoria Island',
        href: '/b/yellow/vi',
        printed: 'usetipme.xyz/b/yellow/vi',
        qr: 'https://usetipme.xyz/b/yellow/vi?src=qr',
        closed: false,
      },
      {
        id: 'l2',
        name: 'Lekki',
        href: null,
        printed: 'usetipme.xyz/b/yellow/lekki',
        qr: null,
        closed: true,
      },
    ],
  );
});

test('placeCards: before the codes load (or before TipMe verifies), no code is drawn', () => {
  const cards = placeCards({
    businessSlug: 'yellow',
    locations,
    codes: null,
    origin: 'https://usetipme.xyz',
  });
  assert.deepEqual(
    cards.map((card) => card.qr),
    [null, null],
  );
  assert.equal(cards[0].href, '/b/yellow/vi');
});

test('staffRows: each person, their place, the business share and where it stands', () => {
  const members = [
    { memberId: 'm1', shownName: 'blessing', locationId: 'l1' },
    { memberId: 'm2', shownName: 'Emeka', locationId: 'l2' },
    { memberId: 'm3', shownName: 'Halima', locationId: 'l1' },
    { memberId: 'm4', shownName: 'Tobi', locationId: 'l1' },
    { memberId: 'm5', shownName: 'Ngozi', locationId: 'l1' },
  ];
  const shares = [
    {
      memberId: 'm1',
      shownName: 'blessing',
      state: 'in_force',
      businessPercent: 10,
      startsOn: '2026-12-01',
    },
    {
      memberId: 'm2',
      shownName: 'Emeka',
      state: 'pending',
      businessPercent: 20,
      proposedBy: 'business',
    },
    {
      memberId: 'm3',
      shownName: 'Halima',
      state: 'pending',
      businessPercent: 30,
      proposedBy: 'member',
    },
    { memberId: 'm4', shownName: 'Tobi', state: 'no_change' },
  ];
  assert.deepEqual(staffRows(members, shares, locations), [
    {
      memberId: 'm1',
      name: 'blessing',
      initial: 'B',
      place: 'Victoria Island',
      percent: '10%',
      tag: { tone: 'ok', text: 'Accepted' },
    },
    {
      memberId: 'm2',
      name: 'Emeka',
      initial: 'E',
      place: 'Lekki',
      percent: '20%',
      tag: { tone: 'warn', text: 'Proposed' },
    },
    {
      memberId: 'm3',
      name: 'Halima',
      initial: 'H',
      place: 'Victoria Island',
      percent: '30%',
      tag: { tone: 'p', text: 'They suggest' },
    },
    {
      memberId: 'm4',
      name: 'Tobi',
      initial: 'T',
      place: 'Victoria Island',
      percent: '0%',
      tag: { tone: 'k', text: 'No change' },
    },
    {
      memberId: 'm5',
      name: 'Ngozi',
      initial: 'N',
      place: 'Victoria Island',
      percent: null,
      tag: null,
    },
  ]);
});

test('staffRows: with sharing not open, no share and no tag', () => {
  assert.deepEqual(
    staffRows(
      [{ memberId: 'm1', shownName: 'Ada', locationId: 'gone' }],
      null,
      locations,
    ),
    [
      {
        memberId: 'm1',
        name: 'Ada',
        initial: 'A',
        place: '',
        percent: null,
        tag: null,
      },
    ],
  );
});

test('tentLines: the table card follows the form, with the reference’s stand-ins', () => {
  assert.deepEqual(
    tentLines({ name: '', slug: '', locationName: '  ' }, 'usetipme.xyz'),
    {
      name: 'Your business',
      place: 'First location',
      address: 'usetipme.xyz/b/your-business',
    },
  );
  assert.deepEqual(
    tentLines(
      { name: ' Mama Put ', slug: 'mama-put', locationName: 'Aka Road' },
      'usetipme.xyz',
    ),
    {
      name: 'Mama Put',
      place: 'Aka Road',
      address: 'usetipme.xyz/b/mama-put',
    },
  );
});

test('roundedQr: the reference’s Rounded code (QSTYLES[1]): finders and the heart’s square left out of the modules', async () => {
  const { roundedQr } = await import('../src/lib/poster-business-qr.ts');
  const qr = roundedQr('https://usetipme.xyz/b/yellow/vi');
  assert.equal(qr.n % 4, 1, 'a QR code is 4k+17 modules wide');
  assert.deepEqual(qr.eyes, [
    [0, 0],
    [qr.n - 7, 0],
    [0, qr.n - 7],
  ]);
  const starts = [...qr.d.matchAll(/M([\d.]+) ([\d.]+)h0/g)].map((m) => [
    Number(m[1]) - 0.5,
    Number(m[2]),
  ]);
  assert.ok(starts.length > 50, 'it draws modules');
  const lo = Math.floor(qr.n / 2) - 3;
  const hi = Math.floor(qr.n / 2) + 3;
  for (const [x, y] of starts) {
    assert.ok(!(x < 7 && y < 7), `module ${x},${y} in a finder`);
    assert.ok(
      !(x >= lo && x <= hi && y >= lo && y <= hi),
      `module ${x},${y} under the heart`,
    );
  }
});
