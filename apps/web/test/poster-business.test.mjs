import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQR from 'jsqr';
import {
  announceSharesChanged,
  SHARES_CHANGED,
} from '../src/lib/business/shares-event.ts';
import { roundedQr, sampleQr } from '../src/lib/poster-business-qr.ts';
import {
  applyChipParts,
  isBusinessApplyPath,
  keepShownWeek,
  nairaBig,
  placeHead,
  placeStampValue,
  staffAmounts,
  weekNaira,
  tapeWord,
  weekBig,
  isBusinessHomePath,
  placeCards,
  placesChip,
  stampValue,
  staffRows,
  tentLines,
  weekAcross,
  weekCountedLine,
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

test('weekNaira: the business’s naira when its week read gives one; the count otherwise (owner, 13 Dec)', () => {
  const ready = weekAcross([{ id: 'a', name: 'A', tips: { n: 4 } }]);
  assert.equal(weekNaira(ready, { totalMinor: '760000' }), '760000');
  // Under 3 across the business, or a total that would give a person away: the count.
  assert.equal(weekNaira(ready, { fewerThan: 3 }), null);
  assert.equal(weekNaira(ready, { hidden: true }), null);
  // The business read failed: the count, as before.
  assert.equal(weekNaira(ready, null), null);
  // Either read still loading: the dash, never a count that turns into naira.
  assert.equal(weekNaira(ready, undefined), 'loading');
  assert.equal(
    weekNaira({ state: 'loading' }, { totalMinor: '760000' }),
    'loading',
  );
  // The places' week failed: Try again, whatever the total.
  assert.equal(weekNaira({ state: 'failed' }, { totalMinor: '1' }), null);
});

test('weekAcross: no place carries naira, only counts', () => {
  const week = weekAcross([{ id: 'a', name: 'A', tips: { n: 4 } }]);
  assert.equal('naira' in week, false);
});

test('placeStampValue: a place’s naira big with its count under, or its count and "amount private this week" (owner, 13 Dec)', () => {
  assert.deepEqual(placeStampValue({ n: 4 }, { totalMinor: '760000' }), {
    value: '₦7,600',
    note: '4 tips this week',
  });
  assert.deepEqual(placeStampValue({ n: 4 }, { hidden: true }), {
    value: '4 tips',
    note: 'amount private this week',
  });
  // Under 3 stays "Fewer than 3", never the number.
  assert.deepEqual(placeStampValue({ fewerThan: 3 }, { hidden: true }), {
    value: 'Fewer than 3',
    note: 'amount private this week',
  });
  // The business week read not there (loading or failed): the count, as before.
  assert.deepEqual(placeStampValue({ n: 4 }, undefined), {
    value: '4 tips',
    note: 'this week',
  });
});

test('placeHead: "This week at Lekki.", the naira or "Amount private this week", the count', () => {
  assert.deepEqual(placeHead('Lekki', { n: 4 }, { totalMinor: '760000' }), {
    title: 'This week at Lekki.',
    naira: '760000',
    count: '4 tips',
    note: null,
  });
  assert.deepEqual(placeHead('Lekki', { fewerThan: 3 }, { hidden: true }), {
    title: 'This week at Lekki.',
    naira: null,
    count: 'Fewer than 3',
    note: 'Amount private this week',
  });
  assert.deepEqual(placeHead('Lekki', { n: 0 }, undefined), {
    title: 'This week at Lekki.',
    naira: null,
    count: '0 tips',
    note: null,
  });
});

test('nairaBig: whole naira while counting, the exact amount once there', () => {
  assert.equal(nairaBig('2470050', 24700), '24,700.50');
  assert.equal(nairaBig('2470000', 24700), '24,700');
  assert.equal(nairaBig('2470000', 1234), '1,234');
  assert.equal(nairaBig('2470000', null), '0');
});

test('staffAmounts: each sharing person’s amount from the insights read; nothing until every place answers', () => {
  const vi = {
    people: [
      { memberId: 'm1', amountMinor: '570000' },
      { memberId: 'm2' },
      { left: true, amountMinor: '1' },
    ],
  };
  const ikoyi = { people: [{ memberId: 'm3', amountMinor: '380000' }] };
  assert.deepEqual(staffAmounts([vi, ikoyi]), {
    m1: '570000',
    m3: '380000',
  });
  assert.equal(staffAmounts([vi, undefined]), null);
  assert.equal(staffAmounts([vi, null]), null);
  assert.deepEqual(staffAmounts([]), {});
});

test('staffRows: with the amounts read, a sharing person’s naira; everyone else reads Private', () => {
  const rows = staffRows(
    [
      { memberId: 'm1', shownName: 'Ada', locationId: 'l1' },
      { memberId: 'm2', shownName: 'Tobi', locationId: 'l1' },
    ],
    null,
    locations,
    { m1: '570000' },
  );
  assert.deepEqual(
    rows.map((row) => row.amount),
    [{ minor: '570000' }, 'private'],
  );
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

test('weekCountedLine: says when the naira was last added up, and nothing it need not', () => {
  // 2026-W42 runs from Monday 12 October to the midnight that starts Monday 19 October, in Lagos.
  const week = (countedTo, total = { totalMinor: '100' }) => ({
    week: '2026-W42',
    total,
    countedTo,
    places: [],
  });
  const during = new Date('2026-10-15T12:00:00Z');
  const after = new Date('2026-10-20T12:00:00Z');
  assert.equal(
    weekCountedLine(week('2026-10-14T23:00:00.000Z'), during),
    'Amounts last updated 15 Oct, 00:00. They update once a day.',
  );
  assert.equal(
    weekCountedLine(week(null, { hidden: true }), during),
    'Amounts show here after midnight, once there are enough tips to keep each one private.',
  );
  assert.equal(weekCountedLine(week(null, { fewerThan: 3 }), during), null);
  // A finished week: only when some of its tips were left out.
  assert.equal(weekCountedLine(week('2026-10-18T23:00:00.000Z'), after), null);
  assert.equal(
    weekCountedLine(week('2026-10-15T23:00:00.000Z'), after),
    'Amounts counted up to 16 Oct, 00:00. Later tips are left out to keep amounts private.',
  );
  assert.equal(weekCountedLine(week(null, { hidden: true }), after), null);
  // Still loading, failed, or an API from before this says nothing.
  assert.equal(weekCountedLine(undefined, during), null);
  assert.equal(weekCountedLine(null, during), null);
  assert.equal(weekCountedLine(week(undefined), during), null);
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
      amount: null,
    },
    // A pending row is a proposal, never the share in force: its percent sits in its tag (M1).
    {
      memberId: 'm2',
      name: 'Emeka',
      initial: 'E',
      place: 'Lekki',
      percent: null,
      tag: { tone: 'warn', text: 'Proposed 20%' },
      amount: null,
    },
    {
      memberId: 'm3',
      name: 'Halima',
      initial: 'H',
      place: 'Victoria Island',
      percent: null,
      tag: { tone: 'p', text: 'They suggest 30%' },
      amount: null,
    },
    {
      memberId: 'm4',
      name: 'Tobi',
      initial: 'T',
      place: 'Victoria Island',
      percent: '0%',
      tag: { tone: 'k', text: 'No change' },
      amount: null,
    },
    {
      memberId: 'm5',
      name: 'Ngozi',
      initial: 'N',
      place: 'Victoria Island',
      percent: null,
      tag: null,
      amount: null,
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
        amount: null,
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

test('roundedQr: the reference’s Rounded code (QSTYLES[1]): finders and the heart’s square left out of the modules', () => {
  const qr = roundedQr('https://usetipme.xyz/b/yellow/vi');
  assert.equal(qr.n % 4, 1, 'a QR code is 4k+17 modules wide');
  assert.deepEqual(qr.eyes, [
    [0, 0],
    [qr.n - 7, 0],
    [0, qr.n - 7],
  ]);
  assert.ok(qr.cells.length > 50, 'it draws modules');
  for (const [x, y] of qr.cells) {
    assert.ok(!(x < 7 && y < 7), `module ${x},${y} in a finder`);
    assert.ok(
      !(x >= qr.lo && x <= qr.hi && y >= qr.lo && y <= qr.hi),
      `module ${x},${y} under the heart`,
    );
  }
});

/**
 * Pixels of a drawn code as the poster draws it: round black modules, purple finders, the purple
 * square with the white heart (as a white square) in the middle, on white with a quiet zone.
 */
function raster(qr, S = 10, margin = 6) {
  const W = (qr.n + 2 * margin) * S;
  const px = new Uint8ClampedArray(W * W * 4).fill(255);
  const set = (x, y, [r, g, b]) => {
    if (x < 0 || y < 0 || x >= W || y >= W) return;
    const i = (y * W + x) * 4;
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  };
  const to = (v) => Math.round((v + margin) * S);
  for (const [x, y] of qr.cells)
    for (let py = to(y); py < to(y + 1); py += 1)
      for (let qx = to(x); qx < to(x + 1); qx += 1) {
        const dx = qx / S - margin - x - 0.5 + 0.5 / S;
        const dy = py / S - margin - y - 0.5 + 0.5 / S;
        if (dx * dx + dy * dy <= 0.25) set(qx, py, [11, 11, 11]);
      }
  const rect = (x0, y0, w, h, c) => {
    for (let py = to(y0); py < to(y0 + h); py += 1)
      for (let qx = to(x0); qx < to(x0 + w); qx += 1) set(qx, py, c);
  };
  const purple = [122, 50, 249];
  for (const [ex, ey] of qr.eyes) {
    rect(ex, ey, 7, 7, purple);
    rect(ex + 1, ey + 1, 5, 5, [255, 255, 255]);
    rect(ex + 2, ey + 2, 3, 3, purple);
  }
  const c = qr.n / 2;
  rect(c - qr.logo / 2, c - qr.logo / 2, qr.logo, qr.logo, purple);
  rect(
    c - qr.logo / 4,
    c - qr.logo / 4,
    qr.logo / 2,
    qr.logo / 2,
    [255, 255, 255],
  );
  return { px, W };
}
const decode = (qr) => {
  const { px, W } = raster(qr);
  return jsQR(px, W, W)?.data ?? null;
};

test('roundedQr decodes to its address, the longest slugs and ?src=qr included (M7)', () => {
  for (const url of [
    'https://usetipme.xyz/b/biz-1a2b3c4d/vi?src=qr',
    `http://localhost:3000/b/${'a'.repeat(40)}/${'b'.repeat(30)}?src=qr`,
    'https://usetipme.xyz/b/the-yellow-chilli-restaurant-and-lounge/victoria-island-annex-two?src=qr',
  ])
    assert.equal(decode(roundedQr(url)), url, url);
});

test('sampleQr: the create card’s code looks like a code but decodes to nothing (C1)', () => {
  const sample = sampleQr();
  assert.ok(sample.cells.length > 100, 'it looks like a code');
  assert.equal(decode(sample), null);
  // A fixed drawing: the same every time, whatever is typed.
  assert.deepEqual(sampleQr(), sample);
});

test('weekBig: no made-up 0 while loading; one tip, two tips (M2)', () => {
  assert.deepEqual(weekBig(true, null), { digits: '–', unit: '' });
  assert.deepEqual(weekBig(false, 1), { digits: '1', unit: 'tip' });
  assert.deepEqual(weekBig(false, 2), { digits: '2', unit: 'tips' });
  assert.deepEqual(weekBig(false, null), { digits: '0', unit: 'tips' });
});

test('keepShownWeek: a failed live re-read keeps what is shown; a first failure shows (M3)', () => {
  const shown = { key: 'k', tips: { a: { n: 4 } } };
  const failed = { key: 'k', tips: { a: null } };
  const fresh = { key: 'k', tips: { a: { n: 5 } } };
  assert.equal(keepShownWeek(shown, failed, true), shown);
  assert.equal(keepShownWeek(null, failed, true), failed);
  assert.equal(keepShownWeek(shown, failed, false), failed);
  assert.equal(keepShownWeek(shown, fresh, true), fresh);
  // A different business, week or attempt is never kept.
  assert.equal(
    keepShownWeek({ key: 'other', tips: { a: { n: 4 } } }, failed, true),
    failed,
  );
});

test('tapeWord: a location is on TipMe or closed on TipMe, never opening hours (M8)', () => {
  assert.equal(tapeWord(false), 'on TipMe');
  assert.equal(tapeWord(true), 'Closed on TipMe');
});

test('applyChipParts: creating is free; Business Pro’s live price only when it was read (I1)', () => {
  assert.deepEqual(applyChipParts(null), {
    lead: 'Free to create',
    price: null,
  });
  assert.deepEqual(applyChipParts('500000'), {
    lead: 'Free to create',
    price: '500000',
  });
  assert.deepEqual(applyChipParts('not money'), {
    lead: 'Free to create',
    price: null,
  });
});

test('announceSharesChanged: a share change is told to the page, with what happened (I2)', () => {
  const target = new EventTarget();
  const heard = [];
  target.addEventListener(SHARES_CHANGED, (event) => heard.push(event.detail));
  announceSharesChanged('proposed', target);
  announceSharesChanged('answered', target);
  assert.deepEqual(heard, [{ kind: 'proposed' }, { kind: 'answered' }]);
});
