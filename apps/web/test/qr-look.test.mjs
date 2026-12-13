import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQR from 'jsqr';
import {
  CARD_COLOURS,
  CODE_COLOURS,
  applyLook,
  looksLikeToday,
} from '../src/lib/qr-look.ts';
import {
  isScannableStyle,
  qrMatrix,
  renderQrPixels,
  styleById,
} from '../src/lib/qr-render.ts';

// The saved look of a Free style's card (poster My QR): colours from the reference's swatches,
// applied over a style. With nothing chosen the style is returned as it is.

const URL_ = 'http://127.0.0.1:3100/@tobi?src=qr';

test('nothing chosen leaves every style exactly as it is today', () => {
  for (const id of ['purple', 'night', 'clean']) {
    const style = styleById(id);
    assert.equal(
      applyLook(style, { codeColour: null, cardColour: null }),
      style,
    );
    assert.equal(looksLikeToday({ codeColour: null, cardColour: null }), true);
  }
});

test('the code colours are the reference’s: black with purple corners, purple, all black', () => {
  const base = styleById('night');
  const classic = applyLook(base, { codeColour: 'classic', cardColour: null });
  assert.equal(classic.dark, '#0b0b0b');
  assert.equal(classic.eye, '#7a32f9');
  const purple = applyLook(base, { codeColour: 'purple', cardColour: null });
  assert.equal(purple.dark, '#7a32f9');
  assert.equal(purple.eye, '#0b0b0b');
  const black = applyLook(base, { codeColour: 'black', cardColour: null });
  assert.equal(black.dark, '#0b0b0b');
  assert.equal(black.eye, '#0b0b0b');
  // The card is not touched by a code colour.
  assert.deepEqual(classic.frame, base.frame);
});

test('the card colours are white, black and purple, lettered so it can be read', () => {
  const base = styleById('purple');
  const white = applyLook(base, { codeColour: null, cardColour: 'white' });
  assert.equal(white.frame.color, '#ffffff');
  assert.equal(white.frameText, '#0b0b0b');
  const black = applyLook(base, { codeColour: null, cardColour: 'black' });
  assert.equal(black.frame.color, '#0b0b0b');
  assert.equal(black.frameText, '#ffffff');
  const purple = applyLook(base, { codeColour: null, cardColour: 'purple' });
  assert.equal(purple.frame.color, '#7a32f9');
  assert.equal(purple.frameText, '#ffffff');
  // The code itself is not touched by a card colour.
  assert.equal(black.dark, base.dark);
});

test('every colour pairing stays scannable: dark modules on the light square', () => {
  for (const id of ['purple', 'night', 'clean'])
    for (const code of [null, ...CODE_COLOURS.map((c) => c.id)])
      for (const card of [null, ...CARD_COLOURS.map((c) => c.id)]) {
        const style = applyLook(styleById(id), {
          codeColour: code,
          cardColour: card,
        });
        assert.ok(isScannableStyle(style), `${id} ${code} ${card}`);
        const matrix = qrMatrix(URL_);
        const { data, width } = renderQrPixels(matrix, style, { scale: 8 });
        assert.equal(
          jsQR(data, width, width)?.data,
          URL_,
          `${id} ${code} ${card}`,
        );
      }
});

test('the swatches are named for a screen reader', () => {
  assert.deepEqual(
    CODE_COLOURS.map((c) => c.label),
    ['Black with purple corners', 'Purple', 'All black'],
  );
  assert.deepEqual(
    CARD_COLOURS.map((c) => c.label),
    ['White card', 'Black card', 'Purple card'],
  );
});
