import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  artTrouble,
  cardColourNow,
  cutWords,
  FREE_SHAPES,
  paperSize,
  saidWords,
  squareCardLines,
} from '../src/lib/redesign-qr.ts';

test('the card is white, or black in the dark look, until a colour is picked', () => {
  assert.equal(cardColourNow(null, 'purple'), 'white');
  assert.equal(cardColourNow(null, 'light'), 'white');
  assert.equal(cardColourNow(null, 'dark'), 'black');
  assert.equal(cardColourNow('white', 'dark'), 'white');
  assert.equal(cardColourNow('purple', 'light'), 'purple');
});

test('why a design didn’t draw: missing things puzzle, failures say sorry and can be tried again', () => {
  const photo = artTrouble('QR_ART_PHOTO_REQUIRED', 'x', 'Photo mosaic');
  assert.equal(photo.mood, 'wonder');
  assert.equal(photo.photo, 'Add a page photo');
  assert.equal(photo.again, false);
  const large = artTrouble('QR_ART_PHOTO_TOO_LARGE', 'Too big for this.', 'M');
  assert.equal(large.words, 'Too big for this.');
  assert.equal(large.photo, 'Change your page photo');
  const gone = artTrouble('QR_CAMPAIGN_NOT_FOUND', 'x', 'Heart');
  assert.equal(gone.mood, 'wonder');
  assert.equal(gone.again, false);
  const other = artTrouble('INTERNAL_ERROR', 'x', 'Heart');
  assert.deepEqual(
    [other.mood, other.title, other.again, other.photo],
    ['oops', 'That didn’t draw', true, null],
  );
  assert.match(other.words, /^We couldn’t draw Heart\./);
  assert.match(
    artTrouble('NETWORK', 'x', 'Heart').words,
    /Check your connection/,
  );
});

test('the card shows the username only, so that is what the switch says', () => {
  assert.equal(
    saidWords('Name and link shown on the card'),
    'Username shown on the card',
  );
  assert.equal(
    saidWords('Name and link hidden on the card'),
    'Username hidden on the card',
  );
  assert.equal(saidWords('Style saved'), 'Style saved');
});

test('the square picture: words, code and username inside the square, code centred without them', () => {
  const lettered = squareCardLines(1000, true);
  assert.ok(lettered.scan > 0 && lettered.scan < lettered.code.y);
  assert.ok(lettered.name > lettered.code.y + lettered.code.side);
  assert.ok(lettered.name < 1000);
  const bare = squareCardLines(1000, false);
  assert.deepEqual(bare.code, { x: 80, y: 80, side: 840 });
  assert.equal(bare.scan, null);
});

test('each shape says its paper and where to cut', () => {
  assert.deepEqual(
    FREE_SHAPES.map((s) => [s.id, paperSize(s.id)]),
    [
      ['a6', 'A6, postcard size'],
      ['tent', 'A6, postcard size'],
      ['sticker', '80 mm across'],
    ],
  );
  assert.equal(paperSize('business'), '90 × 55 mm');
  assert.match(cutWords('tent'), /dashed line/);
  assert.match(cutWords('a6'), /stand it on the counter/);
  assert.equal(cutWords('ticket'), 'Cut along the edge.');
});
