import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addSticker,
  MAX_STICKERS,
  moveSticker,
  overRemoveZone,
  parseStickers,
  peelSticker,
  STICKER_KEY,
  STICKER_KINDS,
  stickerLabel,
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

// Fix batch A (owner, 14 Dec 2026): while a sticker is dragged a remove zone shows; dropping the
// sticker on it peels it off, anywhere else moves it.
test('overRemoveZone: a point inside the zone, edges included, is over it', () => {
  const zone = { left: 100, top: 700, right: 300, bottom: 760 };
  assert.equal(overRemoveZone({ x: 200, y: 730 }, zone), true);
  assert.equal(overRemoveZone({ x: 100, y: 700 }, zone), true);
  assert.equal(overRemoveZone({ x: 300, y: 760 }, zone), true);
  assert.equal(overRemoveZone({ x: 99, y: 730 }, zone), false);
  assert.equal(overRemoveZone({ x: 200, y: 761 }, zone), false);
  assert.equal(overRemoveZone({ x: 200, y: 699 }, zone), false);
});

test('overRemoveZone: no zone on screen is never over it', () => {
  assert.equal(overRemoveZone({ x: 0, y: 0 }, null), false);
  // A hidden zone measures 0 by 0.
  assert.equal(
    overRemoveZone({ x: 0, y: 0 }, { left: 0, top: 0, right: 0, bottom: 0 }),
    false,
  );
});

// Stickers are focusable so Delete can peel one off; each says what it is and how.
test('stickerLabel: names each kind and says Delete removes it', () => {
  assert.equal(stickerLabel('heart'), 'Heart sticker. Press Delete to remove.');
  assert.equal(
    stickerLabel('coin:₦'),
    'Naira coin sticker. Press Delete to remove.',
  );
  assert.equal(
    stickerLabel('coin:$'),
    'Dollar coin sticker. Press Delete to remove.',
  );
  assert.equal(stickerLabel('bell'), 'Bell sticker. Press Delete to remove.');
  assert.equal(
    stickerLabel('word:THANK YOU'),
    '“THANK YOU” sticker. Press Delete to remove.',
  );
  for (const kind of STICKER_KINDS)
    assert.match(
      stickerLabel(kind),
      /^\S.* sticker\. Press Delete to remove\.$/,
    );
});
