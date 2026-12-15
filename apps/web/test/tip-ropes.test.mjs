import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GRIP,
  layoutRow,
  nudge,
  ropeColumns,
  rr,
  smoothScroll,
  stepSwing,
} from '../src/lib/tip-ropes.ts';
import { tipWhen } from '../src/lib/poster-tips.ts';

// The poster Tips' rope physics (plan 2026-12-13-dashboard-tips-fidelity, Task 5), ported from the
// reference's drawRopes() and swing loop (every-screen.html 1380–1460) with the same constants.

test('rr is the reference’s hash: 0 to 1, the same for the same input', () => {
  assert.equal(rr(3, 5), rr(3, 5));
  assert.notEqual(rr(3, 5), rr(4, 5));
  for (let i = 0; i < 50; i += 1) {
    const x = rr(i, 7);
    assert.ok(x >= 0 && x < 1, `${i}: ${x}`);
  }
});

test('ropeColumns: 2 on a phone, 3 to 5 beyond', () => {
  assert.equal(ropeColumns(390), 2);
  assert.equal(ropeColumns(619), 2);
  assert.equal(ropeColumns(620), 3);
  assert.equal(ropeColumns(800), 3);
  assert.equal(ropeColumns(1440), 5);
  assert.equal(ropeColumns(5000), 5);
});

const row = (heights, width = 900) =>
  heights.map((h, k) => ({
    x: (width / (heights.length + 1)) * (k + 1),
    w: 200,
    h,
    i: k,
  }));

test('layoutRow: with equal weights the middle card hangs lowest on the rope', () => {
  const out = layoutRow(row([150, 150, 150]), 900, 0, false);
  assert.ok(out.cards[1].sag > out.cards[0].sag);
  assert.ok(out.cards[1].sag > out.cards[2].sag);
});

test('layoutRow: a heavier card sags more than its neighbours', () => {
  const even = layoutRow(row([150, 150, 150]), 900, 0, false);
  const heavy = layoutRow(row([150, 150, 400]), 900, 0, false);
  const ratio = (o) => o.cards[2].sag / o.cards[1].sag;
  assert.ok(ratio(heavy) > ratio(even));
});

test('layoutRow: the rope is fixed at both ends, 60px outside the row (900 + 120)', () => {
  const out = layoutRow(row([150, 150]), 900, 2, false);
  assert.match(out.path, /^<path d="M0 /);
  assert.match(out.path, / 1020\.0 [\d.]+"/);
});

test('layoutRow: a card hangs GRIP below its clip, with the card’s own weight and length', () => {
  const cards = row([150, 150, 150]);
  const out = layoutRow(cards, 900, 1, true);
  assert.equal(GRIP, 28);
  out.cards.forEach((c, k) => {
    assert.ok(Math.abs(c.top - (c.y + GRIP)) < 0.06, `card ${k}`);
    assert.equal(c.len, 60 + cards[k].h / 2);
    assert.ok(c.g >= 0.8 && c.g <= 1.2);
  });
});

test('layoutRow: the first row has no overlap, the next ones pull up', () => {
  assert.equal(layoutRow(row([150]), 900, 0, false).marginTop, 0);
  const next = layoutRow(row([150]), 900, 1, false).marginTop;
  assert.ok(next <= -30 && next >= -76, String(next));
  const phone = layoutRow(row([150]), 390, 1, true).marginTop;
  assert.ok(phone <= -14 && phone >= -40, String(phone));
});

const card = (over = {}) => ({ a: 0, v: 0, len: 135, g: 1, ph: 0, ...over });

test('stepSwing: a displaced card swings back towards 0', () => {
  const s = [card({ a: 30 })];
  for (let n = 0; n < 120; n += 1) {
    stepSwing(s, 0.016, 0, 0);
  }
  assert.ok(Math.abs(s[0].a) < 30);
});

test('stepSwing: never past 70 degrees, even with a hard pull', () => {
  const s = [card({ a: 69, v: 500 })];
  for (let n = 0; n < 60; n += 1) {
    stepSwing(s, 0.034, 1000, 2600);
    assert.ok(Math.abs(s[0].a) <= 70);
  }
});

test('stepSwing: nothing moves with no breeze, no scroll and no displacement', () => {
  const s = [card()];
  for (let n = 0; n < 10; n += 1) stepSwing(s, 0.016, 0, 0);
  assert.equal(s[0].a, 0);
  assert.equal(s[0].v, 0);
});

test('stepSwing: a held card has no speed', () => {
  const s = [card({ v: 9, held: true })];
  stepSwing(s, 0.016, 0, 0);
  assert.equal(s[0].v, 0);
});

test('smoothScroll: a low-pass that settles to 0 under half a pixel', () => {
  assert.ok(smoothScroll(0, 1000, 0.016) > 0);
  assert.ok(smoothScroll(0, 1000, 0.016) < 1000);
  assert.equal(smoothScroll(0.4, 0, 0.016), 0);
});

test('nudge: a pointer moving over a card pushes it, at most 20px worth', () => {
  const s = card();
  nudge(s, 100);
  assert.equal(s.v, 5);
  nudge(s, -4);
  assert.equal(s.v, 4);
});

// tipWhen: the reference’s when() on Lagos time.
const now = new Date('2026-12-13T12:00:00+01:00').getTime();
const at = (iso) => new Date(iso).toISOString();
test('tipWhen: just now, N min ago, Today, Yesterday, then the date', () => {
  assert.equal(tipWhen(at('2026-12-13T11:59:30+01:00'), now), 'Just now');
  assert.equal(tipWhen(at('2026-12-13T11:30:00+01:00'), now), '30 min ago');
  assert.equal(tipWhen(at('2026-12-13T09:05:00+01:00'), now), 'Today, 09:05');
  assert.equal(
    tipWhen(at('2026-12-12T18:40:00+01:00'), now),
    'Yesterday, 18:40',
  );
  assert.equal(tipWhen(at('2026-11-05T14:05:00+01:00'), now), '5 Nov, 14:05');
});
