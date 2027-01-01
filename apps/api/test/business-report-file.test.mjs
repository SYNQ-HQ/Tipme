import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawBusinessReportPdf } from '../dist/business/report/pdf.js';
import { amountLabel, missingWords } from '@tipme/contracts';
import {
  lookAt,
  reportSheets,
  reportTitle,
} from '../dist/business/report/words.js';
import { createRequire } from 'node:module';
import { IN_MANROPE } from '../dist/business/report/pdf.js';
import { pdfTextOf } from './pdf-text.mjs';

// Business Pro's report as a file (board batch 49): the PDF and the spreadsheet.

const n = (count) => ({ n: count });
const FEW = { fewerThan: 3 };
const HID = { hidden: true };
const person = (shownName, tips, before) => ({
  memberId: shownName,
  shownName,
  tips,
  before,
});
const YABA = {
  locationId: 'yaba',
  name: 'Yaba',
  tips: n(118),
  before: n(101),
  amount: { totalMinor: '28740000', missing: null },
  byDay: [9, 8, 12, 15, 29, 27, 18].map(n),
  busiest: { day: 5, fromHour: 19, toHour: 22 },
  praised: [
    { tag: 'friendly', n: 37 },
    { tag: 'extra_mile', n: 12 },
  ],
  people: [
    person('Ime Udo', n(48), n(40)),
    person('Ṣadé Ọlá', n(41), n(37)),
    person('Chi', FEW, HID),
  ],
  peopleHidden: false,
};
const IKEJA = {
  ...YABA,
  locationId: 'ikeja',
  name: 'Ikeja',
  tips: n(64),
  before: n(71),
  amount: { totalMinor: '17190000', missing: null },
  byDay: [n(4), FEW, n(5), n(9), n(14), n(20), n(10)],
  busiest: { day: 6, fromHour: 13, toHour: 16 },
  people: [],
  peopleHidden: true,
};
const REPORT = {
  period: 'month',
  from: '2026-11',
  to: '2026-11',
  soFar: false,
  before: { from: '2026-10', to: '2026-10' },
  tips: n(182),
  tipsBefore: n(172),
  amount: { totalMinor: '45930000', missing: null },
  amountBefore: '43115000',
  places: [YABA, IKEJA],
  busiest: { day: 5, fromHour: 19, toHour: 22 },
  grid: null,
  praised: [{ tag: 'friendly', n: 61 }],
  days: [
    { from: '2026-11-02', to: '2026-11-02', tips: 9, totalMinor: '2100000' },
    { from: '2026-11-03', to: '2026-11-04', tips: 20, totalMinor: '5000050' },
  ],
  shared: false,
  older: '2026-10',
  newer: null,
};
const EXTRAS = {
  businessName: 'Mama Put',
  quotes: new Map([
    [
      'yaba',
      [
        {
          shownName: 'Ime Udo',
          date: '2026-11-14',
          body: 'Remembered my order from last month.',
        },
      ],
    ],
  ]),
};
const NOW = new Date('2026-12-01T06:00:00Z');
/** Each page's words, with a line that wraps read as one. */
const textOf = async (report, extras = EXTRAS) =>
  pdfTextOf(
    await drawBusinessReportPdf(report, extras, NOW, { compress: false }),
  ).map((page) => page.replace(/\s+/g, ' '));

test('its title says which months', () => {
  assert.equal(reportTitle(REPORT), 'Your tips in November');
  assert.equal(
    reportTitle({ ...REPORT, period: 'quarter', from: '2026-09' }),
    'Your tips, September to November',
  );
  assert.equal(
    reportTitle({ ...REPORT, period: 'year', from: '2026-01', soFar: true }),
    'Your tips in 2026 so far',
  );
  assert.equal(
    reportTitle({ ...REPORT, period: 'year', from: '2026-01', to: '2026-12' }),
    'Your tips in 2026',
  );
});

test('an amount says what it is, and what it leaves out', () => {
  assert.equal(amountLabel(REPORT), 'Kept by your staff');
  // Some went to the business under an agreement: staff didn't keep all of it.
  assert.equal(amountLabel({ ...REPORT, shared: true }), 'After TipMe’s fee');
  const missing = (value) => missingWords({ totalMinor: '1', missing: value });
  assert.equal(missing(null), null);
  assert.match(missing('few'), /^A few tips from quiet days aren’t in it/);
  assert.match(
    missing({ counted: 150, all: 182 }),
    /^From 150 of 182 tips\. The rest came on quiet days/,
  );
  assert.match(
    missingWords({ hidden: true }),
    /once at least 3 of your staff are tipped/,
  );
});

test('what to look at: who grew, who slipped, and the days that bring most', () => {
  assert.deepEqual(lookAt(REPORT), [
    { title: 'Yaba grew', text: '17 more tips than October.' },
    {
      title: 'Ikeja slipped',
      text: '7 fewer tips than October. It’s the only place that fell.',
    },
    {
      title: 'Weekends in Yaba',
      text: 'Friday and Saturday brought 56 of its 118 tips.',
    },
  ]);
  // Two fell: it isn't the only one. A change of one or two is nothing to look at.
  const places = [
    { ...YABA, before: n(119) },
    IKEJA,
    { ...IKEJA, name: 'Surulere', before: n(66) },
  ];
  assert.deepEqual(
    lookAt({ ...REPORT, places }).map(({ title, text }) => [title, text]),
    [
      ['Ikeja slipped', '7 fewer tips than October.'],
      ['Weekends in Yaba', 'Friday and Saturday brought 56 of its 118 tips.'],
    ],
  );
  // A count nobody may see is never compared or added.
  const unsaid = [{ ...YABA, before: FEW, byDay: YABA.byDay.map(() => FEW) }];
  assert.deepEqual(lookAt({ ...REPORT, places: unsaid }), []);
});

test('the PDF says the same as the screen, a page for each place', async () => {
  const pages = await textOf(REPORT);
  const all = pages.join('\n');
  assert.equal(pages.length, 3);
  assert.match(pages[0], /Mama Put/);
  assert.match(pages[0], /Your tips in November/);
  assert.match(pages[0], /Both places, compared with October/);
  assert.match(pages[0], /182/);
  assert.match(pages[0], /₦459,300/);
  assert.match(pages[0], /₦28,150 more than October/);
  assert.match(pages[0], /1 of 3/);
  assert.match(pages[1], /Yaba in November/);
  assert.match(pages[1], /Remembered my order/);
  assert.match(pages[1], /About Ime Udo, 14 November/);
  // Names keep every letter and mark.
  assert.match(all, /Ṣadé Ọlá/);
  assert.match(pages[1], /Fewer than 3/);
  assert.match(pages[2], /Ikeja in November/);
  assert.match(pages[2], /can’t be shown/);
  assert.doesNotMatch(all, /bachs/i);
});

test('with no amount to show there is no naira anywhere, and the PDF says why', async () => {
  const places = REPORT.places.map((place) => ({ ...place, amount: HID }));
  const all = (
    await textOf({
      ...REPORT,
      amount: HID,
      amountBefore: null,
      places,
      days: [],
    })
  ).join('\n');
  assert.doesNotMatch(all, /₦/);
  assert.match(all, /once at least 3 of your staff are tipped/);
});

test('one place, 25 places and long names all fit, and the same report gives the same file', async () => {
  // One place needs no page of its own: its days and people follow the totals.
  const one = await textOf({ ...REPORT, places: [YABA] });
  assert.match(one[0], /Yaba, compared with October/);
  assert.match(one[0], /Tips by day/);
  assert.ok(one.length <= 2, `${one.length} pages`);
  assert.doesNotMatch(one.join(' '), /Tips at each place|Yaba in November/);
  const long =
    'The Mainland Neighbourhood Kitchen and Bakery, Adeniran Ogunsanya';
  const places = Array.from({ length: 25 }, (_, i) => ({
    ...YABA,
    locationId: `p${i}`,
    name: `${long} ${i}`,
    people: Array.from({ length: 25 }, (_, k) =>
      person(`${long} ${k}`, n(30 - k), n(4)),
    ),
  }));
  const extras = {
    businessName: long,
    quotes: new Map([
      [
        'p0',
        Array(3).fill({
          shownName: long,
          date: '2026-11-04',
          body: 'o'.repeat(160),
        }),
      ],
    ]),
  };
  const many = await textOf({ ...REPORT, places }, extras);
  for (let i = 0; i < 25; i += 1)
    assert.ok(
      many.some((page) => page.includes(`${long} ${i} in November`)),
      `place ${i}`,
    );
  assert.match(many.at(-1), new RegExp(`${many.length} of ${many.length}`));
  const draw = () =>
    drawBusinessReportPdf(REPORT, EXTRAS, NOW, { compress: true });
  assert.deepEqual(await draw(), await draw());
});

test('the spreadsheet has days added up, never one tip, and words where a number can’t be said', () => {
  const sheets = reportSheets(REPORT, 'Mama Put');
  assert.deepEqual(
    sheets.map((sheet) => sheet.name),
    ['Summary', 'Places', 'Days', 'Staff'],
  );
  const [summary, places, days, staff] = sheets.map((sheet) => sheet.rows);
  assert.deepEqual(summary.slice(0, 4), [
    ['Business', 'Mama Put'],
    ['Report', 'November 2026'],
    ['Tips', 182],
    ['Kept by your staff (₦)', 459300],
  ]);
  assert.deepEqual(places, [
    ['Place', 'Tips', 'October', 'Kept by your staff (₦)'],
    ['Yaba', 118, 101, 287400],
    ['Ikeja', 64, 71, 171900],
  ]);
  assert.deepEqual(days, [
    ['From', 'To', 'Tips', 'Kept by your staff (₦)'],
    ['2026-11-02', '2026-11-02', 9, 21000],
    ['2026-11-03', '2026-11-04', 20, 50000.5],
  ]);
  assert.deepEqual(staff, [
    ['Place', 'Staff', 'Tips', 'October'],
    ['Yaba', 'Ime Udo', 48, 40],
    ['Yaba', 'Ṣadé Ọlá', 41, 37],
    ['Yaba', 'Chi', 'Fewer than 3', 'Not shown'],
  ]);
  const quiet = reportSheets(
    {
      ...REPORT,
      amount: HID,
      days: [],
      before: null,
      places: [{ ...YABA, amount: HID, before: null }],
    },
    'Mama Put',
  );
  assert.deepEqual(
    quiet.map((sheet) => sheet.name),
    ['Summary', 'Places', 'Staff'],
  );
  assert.deepEqual(quiet[1].rows[1], ['Yaba', 118, 'Not shown']);
});

test('every letter a heading may set in Manrope is in both of its files', () => {
  const pdfkit = createRequire(import.meta.url).resolve('pdfkit');
  const fontkit = createRequire(pdfkit)('fontkit');
  for (const name of ['Manrope-SemiBold.ttf', 'Manrope-Bold.ttf']) {
    const font = fontkit.openSync(
      new URL(`../assets/fonts/${name}`, import.meta.url).pathname,
    );
    for (let code = 0x20; code < 0x2100; code += 1)
      if (IN_MANROPE.test(String.fromCodePoint(code)))
        assert.ok(
          font.hasGlyphForCodePoint(code),
          `${name} has no U+${code.toString(16)}`,
        );
  }
});
