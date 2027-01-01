import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildBusinessReport,
  lastFinishedMonth,
  reportSpan,
  weekFigure,
} from '../dist/index.js';
import { lagosWeekOf, lagosWeekRange } from '@tipme/domain';

// Business Pro's reports (owner, 1 Jan 2027, board batch 49). The rule that matters: a report says
// nothing about one person's money that the week page doesn't already.

const lagos = (iso) => new Date(`${iso}+01:00`);
const NOW = lagos('2026-12-01T09:00:00');
let seq = 0;
/** One paid tip, as the week's figures read it. */
const tip = (who, at, more = {}) => {
  const local = new Date(lagos(at).getTime() + 3_600_000);
  seq += 1;
  return {
    member_id: `m-${who}`,
    profile_id: `p-${who}`,
    active: true,
    shown_name: who,
    share_amounts: false,
    net: '190000',
    at: lagos(at),
    dow: local.getUTCDay(),
    hour: local.getUTCHours(),
    has_note: false,
    tags: null,
    ...more,
  };
};
const day = (n) => `2026-11-${String(n).padStart(2, '0')}`;
const report = (places, more = {}) =>
  buildBusinessReport({
    period: 'month',
    span: reportSpan('month', '2026-11'),
    places: places.map(([id, rows]) => ({ id, name: id, rows })),
    now: NOW,
    ...more,
  });
/** Four people each tipped once a day: every day can be added. */
const busy = (from, to, people = ['Ime', 'Ada', 'Bola', 'Sade']) =>
  Array.from({ length: to - from + 1 }, (_, i) =>
    people.map((who, k) => tip(who, `${day(from + i)}T1${k}:00:00`)),
  ).flat();

test('a month is the newest finished one from 03:00 on the 1st, once late confirmations are in', () => {
  assert.equal(lastFinishedMonth(lagos('2026-12-01T02:59:00')), '2026-10');
  assert.equal(lastFinishedMonth(lagos('2026-12-01T03:00:00')), '2026-11');
  assert.equal(lastFinishedMonth(lagos('2027-01-31T23:00:00')), '2026-12');
});

test('a month, three months and a year, and what each is compared with', () => {
  assert.deepEqual(reportSpan('month', '2026-01'), {
    from: '2026-01',
    to: '2026-01',
    before: { from: '2025-12', to: '2025-12' },
  });
  assert.deepEqual(reportSpan('quarter', '2026-11'), {
    from: '2026-09',
    to: '2026-11',
    before: { from: '2026-06', to: '2026-08' },
  });
  assert.deepEqual(reportSpan('year', '2026-11'), {
    from: '2026-01',
    to: '2026-11',
    before: null,
  });
});

test('tips, naira, places, busiest and the days add up', () => {
  const yaba = busy(1, 30);
  const ikeja = busy(1, 30, ['Uche', 'Kemi', 'Tola']);
  const r = report([
    ['yaba', yaba],
    ['ikeja', ikeja],
  ]);
  assert.deepEqual(r.tips, { n: 210 });
  // Sunday the 1st and the last day are in it, and nothing is left out.
  assert.deepEqual(r.amount, {
    totalMinor: String(210 * 190000),
    missing: null,
  });
  const [a, b] = r.places;
  assert.deepEqual(a.amount, {
    totalMinor: String(120 * 190000),
    missing: null,
  });
  assert.deepEqual(b.amount, {
    totalMinor: String(90 * 190000),
    missing: null,
  });
  assert.equal(
    r.days.reduce((sum, d) => sum + BigInt(d.totalMinor), 0n),
    BigInt(r.amount.totalMinor),
  );
  assert.equal(r.days.length, 30);
  assert.deepEqual(r.days[0], {
    from: '2026-11-01',
    to: '2026-11-01',
    tips: 7,
    totalMinor: String(7 * 190000),
  });
  // Three hours, the earliest of the busiest: every day is the same, so Monday.
  assert.deepEqual(r.busiest, { day: 1, fromHour: 10, toHour: 13 });
  assert.equal(r.grid.length, 7);
  assert.equal(r.before, null);
  assert.equal(r.tipsBefore, null);
});

test('only the month’s own tips, Lagos midnight to Lagos midnight', () => {
  const r = report([
    [
      'yaba',
      [
        ...busy(10, 12),
        tip('Ime', '2026-10-31T23:59:59'),
        tip('Ime', '2026-12-01T00:00:00'),
      ],
    ],
  ]);
  assert.deepEqual(r.tips, { n: 12 });
});

test('fewer than 3 people tipped: how many tips, and no naira', () => {
  const r = report([['yaba', busy(1, 30, ['Ime', 'Ada'])]]);
  assert.deepEqual(r.tips, { n: 60 });
  assert.deepEqual(r.amount, { hidden: true });
  assert.deepEqual(r.places[0].amount, { hidden: true });
  assert.deepEqual(r.days, []);
});

test('tips too few to add stay out of the amount, and the report says how many', () => {
  // A full first week, then one tip on the last day, which can't be added by itself.
  const one = report([
    ['yaba', [...busy(2, 8), tip('Ime', `${day(30)}T12:00:00`)]],
  ]);
  assert.deepEqual(one.tips, { n: 29 });
  assert.deepEqual(one.amount, {
    totalMinor: String(28 * 190000),
    missing: 'few',
  });
  // Ime alone, four times in one week: four tips, but one person's.
  const four = report([
    [
      'yaba',
      [
        ...busy(2, 8),
        ...[16, 17, 18, 19].map((n) => tip('Ime', `${day(n)}T12:00:00`)),
      ],
    ],
  ]);
  assert.deepEqual(four.amount, {
    totalMinor: String(28 * 190000),
    missing: { counted: 28, all: 32 },
  });
});

test('one and two never leave as numbers, and nobody’s count can be worked out', () => {
  const r = report([
    [
      'yaba',
      [
        ...busy(2, 8, ['Ime', 'Ada', 'Bola']),
        tip('Sade', `${day(9)}T12:00:00`, { has_note: true, tags: ['fast'] }),
      ],
    ],
  ]);
  const sade = r.places[0].people.find((p) => p.shownName === 'Sade');
  assert.deepEqual(sade.tips, { fewerThan: 3 });
  // 22 in all, 7 and 7 shown: a third 7 shown would leave exactly one for Sade.
  assert.equal(
    r.places[0].people.filter((p) => 'hidden' in p.tips).length > 0,
    true,
  );
  assert.deepEqual(r.places[0].praised, [], 'one note is not praise yet');
});

test('someone who left is in the total and has no row', () => {
  const r = report([
    [
      'yaba',
      [
        ...busy(2, 8),
        ...[3, 4, 5].map((n) =>
          tip('Gone', `${day(n)}T18:00:00`, { active: false }),
        ),
      ],
    ],
  ]);
  assert.deepEqual(r.tips, { n: 31 });
  assert.equal(JSON.stringify(r).includes('Gone'), false);
});

test('praise counts words said at least three times, most first', () => {
  const said = (who, n, tags) =>
    tip(who, `${day(n)}T12:00:00`, { has_note: true, tags });
  const r = report([
    [
      'yaba',
      [
        ...busy(2, 8),
        ...[2, 3, 4, 5].map((n) => said('Ime', n, ['friendly', 'fast'])),
        ...[2, 3].map((n) => said('Ada', n, ['friendly', 'made_my_day'])),
        said('Ada', 4, ['fast']),
      ],
    ],
  ]);
  assert.deepEqual(r.praised, [
    { tag: 'friendly', n: 6 },
    { tag: 'fast', n: 5 },
  ]);
  assert.deepEqual(r.places[0].praised, r.praised);
});

test('compared with the month before: amounts only when neither leaves a tip out', () => {
  const october = Array.from({ length: 28 }, (_, i) =>
    ['Ime', 'Ada', 'Bola'].map((who) =>
      tip(who, `2026-10-${String(i + 1).padStart(2, '0')}T12:00:00`),
    ),
  ).flat();
  const both = report([['yaba', [...october, ...busy(1, 30)]]]);
  assert.deepEqual(both.before, { from: '2026-10', to: '2026-10' });
  assert.deepEqual(both.tipsBefore, { n: 84 });
  assert.equal(both.amountBefore, String(84 * 190000));
  assert.deepEqual(both.places[0].before, { n: 84 });
  assert.deepEqual(
    both.places[0].people.find((p) => p.shownName === 'Ime').before,
    { n: 28 },
  );
  // Sade only started in November.
  assert.deepEqual(
    both.places[0].people.find((p) => p.shownName === 'Sade').before,
    { n: 0 },
  );
  const left = report([
    ['yaba', [...october, ...busy(1, 20), tip('Ime', `${day(30)}T12:00:00`)]],
  ]);
  assert.equal(left.amountBefore, null);
});

test('late-night tips count for the night before', () => {
  const r = report([
    [
      'yaba',
      [
        ...busy(2, 8),
        // Saturday the 7th, one in the morning: Friday night.
        ...Array.from({ length: 12 }, (_, i) =>
          tip(['Ime', 'Ada', 'Bola'][i % 3], `${day(7)}T01:0${i % 10}:00`),
        ),
      ],
    ],
  ]);
  assert.equal(r.grid[4][3], 4, 'Friday night is the busiest');
  assert.equal(r.grid[5][3], 0);
});

// ---- Nobody is given away ----

/** The rank of integer rows, over fractions kept as floats (the rows are small and sparse). */
function rank(rows) {
  const m = rows.map((row) => [...row]);
  let at = 0;
  for (let col = 0; col < (m[0]?.length ?? 0) && at < m.length; col += 1) {
    let best = at;
    for (let i = at; i < m.length; i += 1)
      if (Math.abs(m[i][col]) > Math.abs(m[best][col])) best = i;
    if (Math.abs(m[best][col]) < 1e-9) continue;
    [m[at], m[best]] = [m[best], m[at]];
    for (let i = at + 1; i < m.length; i += 1) {
      const by = m[i][col] / m[at][col];
      if (by)
        for (let c = col; c < m[i].length; c += 1) m[i][c] -= by * m[at][c];
    }
    at += 1;
  }
  return at;
}
/** The people some sum of what is known says something about them alone. */
const givenAway = (known, tips) => {
  const all = rank(known);
  return [...new Set(tips.map((t) => t.profile_id))].filter((who) => {
    const others = tips.map((t, i) => (t.profile_id === who ? -1 : i));
    const keep = others.filter((i) => i >= 0);
    return all > rank(known.map((row) => keep.map((i) => row[i])));
  });
};
/** A small generator, so a failure can be run again. */
const random = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

test('with every week and every report in hand, no report gives anyone away the week page doesn’t', () => {
  let reports = 0;
  let amounts = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const roll = random(seed);
    const people = [...'ABCDEFGHIJ'].map((name, i) => ({
      name,
      place: i % 2 ? 'x' : 'y',
      share: roll() < 0.2,
      active: roll() > 0.1,
    }));
    const tips = [];
    const start = lagos('2026-10-26T00:00:00').getTime();
    for (let d = 0; d < 42; d += 1)
      for (const who of people)
        if (roll() < [0.05, 0.2, 0.5, 0.8, 0.95][seed % 5]) {
          const at = new Date(start + d * 86_400_000 + 12 * 3_600_000);
          tips.push({
            ...tip(who.name, at.toISOString().slice(0, 19)),
            at,
            place: who.place,
            share_amounts: who.share,
            active: who.active,
            net: String(1000 + tips.length),
          });
        }
    const index = new Map(tips.map((t, i) => [t.net, i]));
    const row = (some) => {
      const out = new Array(tips.length).fill(0);
      for (const t of some) out[index.get(t.net)] = 1;
      return out;
    };
    const reads = (from, to) =>
      ['x', 'y'].map((id) => ({
        id,
        rows: tips.filter((t) => t.place === id && t.at >= from && t.at < to),
      }));
    const weeks = [];
    // What the week page says at every midnight, and who shares their amounts.
    for (let w = start; w < start + 42 * 86_400_000; w += 7 * 86_400_000) {
      const range = lagosWeekRange(lagosWeekOf(new Date(w)));
      for (let d = 1; d <= 7; d += 1) {
        const now = new Date(range.from.getTime() + d * 86_400_000);
        const some = reads(range.from, now);
        const figure = weekFigure(some, range, now);
        if (figure.countedTo === null) continue;
        const counted = (t) => t.at >= range.from && t.at < figure.countedTo;
        weeks.push(row(tips.filter(counted)));
        for (const id of ['x', 'y'])
          if ('totalMinor' in figure.amounts.get(id))
            weeks.push(row(tips.filter((t) => t.place === id && counted(t))));
      }
    }
    const before = givenAway(weeks, tips);
    const known = [...weeks];
    for (const [period, month] of [
      ['month', '2026-10'],
      ['month', '2026-11'],
      ['month', '2026-12'],
      ['quarter', '2026-12'],
    ]) {
      const r = buildBusinessReport({
        period,
        span: reportSpan(period, month),
        places: ['x', 'y'].map((id) => ({
          id,
          name: id,
          rows: tips.filter((t) => t.place === id),
        })),
        now: lagos('2027-01-01T09:00:00'),
      });
      reports += 1;
      // Each tip's naira is its own number, so a sum says which tips are in it: every days' row is.
      for (const days of r.days) {
        const from = lagos(`${days.from}T00:00:00`);
        const to = new Date(
          lagos(`${days.to}T00:00:00`).getTime() + 86_400_000,
        );
        const some = tips.filter((t) => t.at >= from && t.at < to);
        assert.equal(
          some.reduce((sum, t) => sum + BigInt(t.net), 0n).toString(),
          days.totalMinor,
        );
        known.push(row(some));
      }
      for (const place of r.places)
        if ('totalMinor' in place.amount) {
          amounts += 1;
          known.push(row(countedAt(place, r, tips)));
        }
    }
    assert.deepEqual(givenAway(known, tips), before, `seed ${seed}`);
  }
  assert.ok(reports > 100 && amounts > 40, `${reports} reports, ${amounts}`);
});

/** The tips behind a place's naira: a set of the report's days whose sum at that place it is. */
function countedAt(place, r, tips) {
  const days = r.days.map((d) => {
    const from = lagos(`${d.from}T00:00:00`);
    const to = new Date(lagos(`${d.to}T00:00:00`).getTime() + 86_400_000);
    return tips.filter(
      (t) => t.place === place.locationId && t.at >= from && t.at < to,
    );
  });
  // By week, since a place is in or out of a whole week.
  const weeks = new Map();
  for (const some of days)
    for (const t of some) {
      const week = lagosWeekOf(t.at);
      weeks.set(week, [...(weeks.get(week) ?? []), t]);
    }
  const lists = [...weeks.values()];
  for (let mask = 1; mask < 1 << lists.length; mask += 1) {
    const some = lists.filter((_, i) => mask & (1 << i)).flat();
    if (
      some.reduce((sum, t) => sum + BigInt(t.net), 0n).toString() ===
      place.amount.totalMinor
    )
      return some;
  }
  throw new Error('a place’s naira is no sum of the week page’s days');
}
