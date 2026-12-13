import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  paperCard,
  paperCode,
  paperCodeSvg,
  paperGrid,
} from '../src/lib/qr-paper.ts';

// The poster My QR's paper card (owner, 13 Dec 2026): the reference's .qrcardx, a white paper card
// with the code in its white box (reference qrSvg). The person's style and colours pick the code's
// shape and colours where the reference has them; the card is the reference's, never the style's
// frame (the purple card with a white panel was the share picture, not the reference's card).

const URL_ = 'http://127.0.0.1:3100/@tobi?src=qr';

/** What a phone reads from the code as drawn: each module a block of pixels, the mark dark. */
function decode(text, code) {
  const grid = paperGrid(text, code);
  const px = 8;
  const quiet = 4;
  const width = (grid.n + quiet * 2) * px;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  const dark = (r, c) =>
    grid.drawn(r, c) ||
    grid.finder(r, c) ||
    (grid.mark !== null &&
      c + 0.5 >= grid.mark.x &&
      c + 0.5 <= grid.mark.x + grid.mark.size &&
      r + 0.5 >= grid.mark.y &&
      r + 0.5 <= grid.mark.y + grid.mark.size);
  for (let r = 0; r < grid.n; r += 1)
    for (let c = 0; c < grid.n; c += 1) {
      if (!dark(r, c)) continue;
      for (let dy = 0; dy < px; dy += 1)
        for (let dx = 0; dx < px; dx += 1) {
          const i =
            (((r + quiet) * px + dy) * width + (c + quiet) * px + dx) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
    }
  return jsQR(data, width, width)?.data;
}

test('nothing chosen is the reference default: black code with purple corners on a white card', () => {
  const code = paperCode('purple', null);
  assert.equal(code.body, '#0b0b0b');
  assert.equal(code.eye, '#7a32f9');
  assert.deepEqual(paperCard(null), {
    id: 'white',
    className: '',
    card: '#ffffff',
    text: '#0b0b0b',
  });
});

test('the card follows the reference swatches: white, black (.dk) and purple (.pp)', () => {
  assert.equal(paperCard('white').className, '');
  assert.equal(paperCard('black').className, 'dk');
  assert.equal(paperCard('purple').className, 'pp');
  assert.equal(paperCard('purple').card, '#7a32f9');
  assert.equal(paperCard('black').text, '#ffffff');
});

test('the Purple style is the reference Rounded: dot modules, rounded corners, the heart mark', () => {
  assert.deepEqual(
    { ...paperCode('purple', null), body: undefined, eye: undefined },
    {
      module: 'round',
      finder: 'round',
      mark: true,
      body: undefined,
      eye: undefined,
    },
  );
  const svg = paperCodeSvg(URL_, paperCode('purple', null));
  assert.match(svg, /a\.5 \.5 0 1 0 1 0a\.5 \.5 0 1 0-1 0z/);
  // The corner rings are rounded (reference R.round = [2, 1]) and in the corner colour.
  assert.match(svg, /width="6" height="6" rx="2" fill="none" stroke="#7a32f9"/);
  assert.match(svg, /width="3" height="3" rx="1" fill="#7a32f9"/);
  // The centre mark: a purple rounded square with a white heart.
  assert.match(svg, /rx="1\.8" fill="#7a32f9"/);
  assert.match(
    svg,
    /<path transform="[^"]*scale\(\.135\)" d="M16 29C6 21[^"]*" fill="#fff"/,
  );
});

test('Night and Clean are the reference Classic: square modules, square corners, no mark', () => {
  for (const id of ['night', 'clean']) {
    const code = paperCode(id, null);
    assert.equal(code.module, 'square');
    assert.equal(code.finder, 'square');
    assert.equal(code.mark, false);
    const svg = paperCodeSvg(URL_, code);
    assert.doesNotMatch(svg, /a\.5 \.5/);
    assert.doesNotMatch(svg, /scale\(\.135\)/);
    assert.match(svg, /width="6" height="6" rx="0"/);
  }
});

test('a chosen colour colours the code and its corners, as the reference swatches', () => {
  const purple = paperCode('purple', 'purple');
  assert.deepEqual([purple.body, purple.eye], ['#7a32f9', '#0b0b0b']);
  const black = paperCode('night', 'black');
  assert.deepEqual([black.body, black.eye], ['#0b0b0b', '#0b0b0b']);
  const svg = paperCodeSvg(URL_, purple);
  assert.match(svg, /<path d="[^"]*" fill="#7a32f9"\/>|fill="#7a32f9"/);
  assert.match(svg, /stroke="#0b0b0b"/);
});

test('every look still reads the link, the heart mark included (high error correction)', () => {
  for (const id of ['purple', 'night', 'clean'])
    for (const colour of [null, 'classic', 'purple', 'black'])
      assert.equal(
        decode(URL_, paperCode(id, colour)),
        URL_,
        `${id} ${colour}`,
      );
  const long =
    'http://127.0.0.1:3100/@a_thirty_character_handle_abcde/a-campaign-ending-of-thirty-c?src=qr';
  assert.equal(decode(long, paperCode('purple', null)), long);
});

test('the code carries four modules of white quiet zone itself, on screen and in print, whatever the card', () => {
  for (const id of ['purple', 'night']) {
    const code = paperCode(id, null);
    const n = paperGrid(URL_, code).n;
    for (const print of [false, true]) {
      const svg = paperCodeSvg(URL_, code, { print });
      // The white square spans four modules past the code on every side, so dark paper (a black
      // or purple card) never sits closer than that, with or without the box's padding.
      assert.match(svg, new RegExp(`viewBox="-4 -4 ${n + 8} ${n + 8}"`));
      assert.match(
        svg,
        new RegExp(
          `<rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fff"/>`,
        ),
      );
      // Nothing is drawn in the quiet zone.
      const marks = svg.replace(/<rect x="-4"[^>]*fill="#fff"\/>/, '');
      for (const [, x, y] of marks.matchAll(
        /(?:M| x=")(-?[\d.]+)[ "](?: y=")?(-?[\d.]+)/g,
      )) {
        assert.ok(Number(x) >= 0 && Number(x) <= n, `${id} x ${x}`);
        assert.ok(Number(y) >= 0 && Number(y) <= n, `${id} y ${y}`);
      }
    }
  }
  const code = paperCode('night', null);
  const print = paperCodeSvg(URL_, code, { print: true });
  assert.match(print, /<svg [^>]*width="60mm" height="60mm"/);
  assert.doesNotMatch(print, /<image|<script|data:/);
  assert.equal(paperCodeSvg(URL_, code), paperCodeSvg(URL_, code));
});

test('error correction: M without a centre mark (Classic), H when the heart covers the middle', () => {
  for (const url of [
    URL_,
    'http://127.0.0.1:3100/@a_thirty_character_handle_abcde/a-campaign-ending-of-thirty-c?src=qr',
  ]) {
    assert.equal(paperGrid(url, paperCode('night', null)).ec, 'M');
    assert.equal(paperGrid(url, paperCode('clean', 'black')).ec, 'M');
    assert.equal(paperGrid(url, paperCode('purple', null)).ec, 'H');
    assert.equal(
      paperGrid(url, paperCode('night', null)).n,
      QRCode.create(url, { errorCorrectionLevel: 'M' }).modules.size,
    );
    assert.equal(
      paperGrid(url, paperCode('purple', null)).n,
      QRCode.create(url, { errorCorrectionLevel: 'H' }).modules.size,
    );
  }
});

test('the swatches the card shows are the inks the API draws a Pro design in', async () => {
  const { QR_CODE_COLOUR_INKS } = await import('@tipme/contracts');
  const { CODE_COLOURS } = await import('../src/lib/qr-look.ts');
  for (const colour of CODE_COLOURS)
    assert.deepEqual(QR_CODE_COLOUR_INKS[colour.id], {
      body: colour.body,
      eye: colour.eye,
    });
});

test('dots are for data modules only: timing, alignment and format modules stay whole squares', () => {
  const code = paperCode('purple', null);
  const grid = paperGrid(URL_, code);
  const svg = paperCodeSvg(URL_, code);
  const squares = new Set(
    [...svg.matchAll(/M(\d+) (\d+)h1\.02v1\.02h-1\.02z/g)].map(
      ([, x, y]) => `${x},${y}`,
    ),
  );
  const dots = new Set(
    [...svg.matchAll(/M(\d+) ([\d.]+)a\.5 \.5/g)].map(
      ([, x, y]) => `${x},${Number(y) - 0.5}`,
    ),
  );
  let whole = 0;
  for (let r = 0; r < grid.n; r += 1)
    for (let c = 0; c < grid.n; c += 1) {
      if (!grid.drawn(r, c)) continue;
      const key = `${c},${r}`;
      if (grid.reserved(r, c)) {
        whole += 1;
        assert.ok(squares.has(key) && !dots.has(key), `function ${key}`);
      } else assert.ok(dots.has(key) && !squares.has(key), `data ${key}`);
    }
  // The timing rows and the alignment pattern are there to be kept whole.
  assert.ok(whole > 10, `${whole} function modules`);
});
