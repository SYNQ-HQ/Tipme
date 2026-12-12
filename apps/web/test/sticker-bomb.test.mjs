import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addSticker,
  MAX_STICKERS,
  moveSticker,
  parseStickers,
  peelSticker,
  STICKER_KEY,
  STICKER_KINDS,
} from '../src/lib/sticker-bomb.ts';

// The sticker bomb (plan 2026-12-12-dashboard-home-fidelity, Task 6; COMPONENTS §8): stickers the
// person slaps on Home, kept in this browser, 24 at most.

const valid = { id: 'a', kind: 'heart', x: 0.5, y: 0.5, r: 4 };

test('parseStickers keeps only valid stickers', () => {
  assert.equal(STICKER_KEY, 'tm-dp-stickers');
  assert.deepEqual(parseStickers(null), []);
  assert.deepEqual(parseStickers('x'), []);
  assert.deepEqual(parseStickers('{"id":1}'), []);
  assert.deepEqual(parseStickers('[{"id":1}]'), []);
  assert.deepEqual(
    parseStickers(JSON.stringify([valid, { ...valid, kind: 'nope' }])),
    [valid],
  );
  assert.deepEqual(
    parseStickers(JSON.stringify([{ ...valid, x: Number.NaN }])),
    [],
  );
});

test('addSticker keeps 24 at most, dropping the oldest', () => {
  let list = [];
  let n = 0;
  const rnd = () => ((n += 0.37), n % 1);
  for (let i = 0; i < MAX_STICKERS; i += 1)
    list = addSticker(list, rnd, `s${i}`);
  assert.equal(list.length, 24);
  list = addSticker(list, rnd, 'last');
  assert.equal(list.length, 24);
  assert.equal(list[0].id, 's1');
  assert.equal(list.at(-1).id, 'last');
  for (const s of list) {
    assert.ok(STICKER_KINDS.includes(s.kind));
    assert.ok(s.x >= 0.05 && s.x <= 0.95, `x ${s.x}`);
    assert.ok(s.y >= 0.05 && s.y <= 0.95, `y ${s.y}`);
    assert.ok(s.r >= -14 && s.r <= 14, `r ${s.r}`);
  }
});

test('positions stay in 0.05–0.95, even at the random extremes', () => {
  for (const r of [0, 0.999999]) {
    const [s] = addSticker([], () => r, 'x');
    assert.ok(s.x >= 0.05 && s.x <= 0.95);
    assert.ok(s.y >= 0.05 && s.y <= 0.95);
  }
  const moved = moveSticker([valid], 'a', 2, -1);
  assert.deepEqual([moved[0].x, moved[0].y], [0.95, 0.05]);
});

test('peelSticker removes by id', () => {
  const list = [valid, { ...valid, id: 'b' }];
  assert.deepEqual(
    peelSticker(list, 'a').map((s) => s.id),
    ['b'],
  );
});
