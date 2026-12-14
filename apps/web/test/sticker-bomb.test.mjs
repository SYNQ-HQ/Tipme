import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  addSticker,
  MAX_STICKERS,
  MODAL_OPEN_SELECTOR,
  moveSticker,
  overRemoveZone,
  parseStickers,
  peelSticker,
  STICKER_KEY,
  STICKER_KINDS,
  stickerBombRenders,
  stickerLabel,
  stickersShown,
  stickersShownAt,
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

// Owner, 13 Dec 2026 (DESIGN §13 item 2, option A): "+ Sticker" and the stickers on every poster
// screen, through the frame, except Withdraw and while a sheet or dialog is open.

test('stickersShownAt: every dashboard screen but Withdraw', () => {
  for (const path of [
    '/dashboard',
    '/dashboard/tips',
    '/dashboard/tips/abc',
    '/dashboard/earnings',
    '/dashboard/settings',
    '/dashboard/qr',
    '/dashboard/whats-new',
    '/dashboard/help',
    // Only Withdraw itself and its sub-paths, not a page that starts with the same letters.
    '/dashboard/withdrawals',
  ])
    assert.equal(stickersShownAt(path), true, path);
  for (const path of [
    '/dashboard/withdraw',
    '/dashboard/withdraw/',
    '/dashboard/withdraw/anything',
    '/dashboard/withdraw/a/b',
  ])
    assert.equal(stickersShownAt(path), false, path);
});

test('stickersShown: never while a sheet or dialog is open', () => {
  assert.equal(
    stickersShown({ pathname: '/dashboard', modalOpen: false }),
    true,
  );
  assert.equal(
    stickersShown({ pathname: '/dashboard', modalOpen: true }),
    false,
  );
  assert.equal(
    stickersShown({ pathname: '/dashboard/withdraw', modalOpen: false }),
    false,
  );
});

test('an open sheet or dialog is any open <dialog> or shown modal dialog role', () => {
  const parts = MODAL_OPEN_SELECTOR.split(',').map((s) => s.trim());
  assert.ok(parts.includes('dialog[open]'));
  // PR #486 review: My QR keeps its closed full-screen view in the page as a hidden
  // role="dialog" aria-modal element; a hidden one is not open, so "+ Sticker" still shows.
  assert.ok(parts.includes('[role="dialog"][aria-modal="true"]:not([hidden])'));
  assert.ok(
    parts.includes('[role="alertdialog"][aria-modal="true"]:not([hidden])'),
  );
});

test('stickerBombRenders: inside the frame, only the frame’s copy draws', () => {
  // Outside the frame (no poster frame around it) a page's own copy draws.
  assert.equal(stickerBombRenders({ framed: false, fromFrame: false }), true);
  // Inside the frame: the frame's copy draws, and a page's own copy is harmless (nothing).
  assert.equal(stickerBombRenders({ framed: true, fromFrame: true }), true);
  assert.equal(stickerBombRenders({ framed: true, fromFrame: false }), false);
});

const source = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('the frame draws the sticker bomb once; Home no longer draws its own', () => {
  const frame = source('app/dashboard/poster-frame.tsx');
  assert.equal(frame.match(/<StickerBomb\b/g)?.length, 1);
  assert.match(frame, /<StickerBomb[^>]*\bfromFrame\b/);
  assert.match(
    frame,
    /stickersShown\(\{ pathname, modalOpen: useModalOpen\(\) \}\)/,
  );
  assert.doesNotMatch(
    source('app/dashboard/poster-home.tsx'),
    /<StickerBomb\b/,
  );
});

test('Tips no longer draws its own sticker bomb; the frame does', () => {
  assert.doesNotMatch(
    source('components/dashboard-poster/tips/poster-tips.tsx'),
    /StickerBomb\b/,
  );
});

test('the sticker bomb yields to the frame’s copy and hides while a sheet is open', () => {
  const bomb = source('components/dashboard-poster/sticker-bomb.tsx');
  assert.match(bomb, /stickerBombRenders\(/);
  assert.match(bomb, /MODAL_OPEN_SELECTOR/);
  assert.match(bomb, /MutationObserver/);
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
