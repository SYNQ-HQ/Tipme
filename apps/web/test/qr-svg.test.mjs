import assert from 'node:assert/strict';
import { test } from 'node:test';
import { qrSvg } from '../src/lib/qr-svg.ts';
import { qrMatrix, styleById } from '../src/lib/qr-render.ts';
import { applyLook } from '../src/lib/qr-look.ts';

// "SVG for print" (reference qrsvg): the code as vector, in the style's colours, with its quiet zone.

const URL_ = 'http://127.0.0.1:3100/@tobi?src=qr';

/** The squares of a square-module code, read back out of its path. */
function modulesOf(svg) {
  const found = new Set();
  for (const [, x, y] of svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g))
    found.add(`${x},${y}`);
  return found;
}

test('a square style is a vector: every dark module once (the three corners drawn whole), nothing else', () => {
  const style = styleById('night');
  const svg = qrSvg(URL_, style);
  assert.match(svg, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.doesNotMatch(svg, /<image|<script|data:/);
  const matrix = qrMatrix(URL_);
  const quiet = 4;
  const want = new Set();
  const finder = (r, c) =>
    (r < 7 && c < 7) ||
    (r < 7 && c >= matrix.size - 7) ||
    (r >= matrix.size - 7 && c < 7);
  for (let r = 0; r < matrix.size; r += 1)
    for (let c = 0; c < matrix.size; c += 1)
      if (matrix.isDark(r, c) && !finder(r, c))
        want.add(`${c + quiet},${r + quiet}`);
  assert.deepEqual(modulesOf(svg), want);
  assert.match(
    svg,
    new RegExp(`viewBox="0 0 ${matrix.size + 8} ${matrix.size + 8}"`),
  );
});

test('the light square is drawn behind the code, so it scans on any paper', () => {
  const svg = qrSvg(URL_, styleById('night'));
  assert.match(svg, /<rect width="\d+" height="\d+" fill="#ffffff"\/>/);
});

test('code colour and corner colour come from the look: corners drawn in their own colour', () => {
  const style = applyLook(styleById('night'), {
    codeColour: 'classic',
    cardColour: null,
  });
  const svg = qrSvg(URL_, style);
  assert.match(svg, /fill="#0b0b0b"/);
  assert.match(svg, /fill="#7a32f9"/);
  // Three corners, each a ring and a core, in the corner colour; the body is not.
  const corners = svg.match(
    /<path fill="#7a32f9" fill-rule="evenodd" d="([^"]*)"\/>/,
  );
  assert.ok(corners);
  assert.equal(corners[1].split('M').length - 1, 9);
  assert.doesNotMatch(svg, /<path fill="#0b0b0b" d="[^"]*h7v7/);
});

test('rounded and dot styles draw their own shapes, finders stay square', () => {
  const rounded = qrSvg(URL_, styleById('purple'));
  assert.match(rounded, /<rect [^>]*rx=/);
  const dot = qrSvg(URL_, {
    ...styleById('night'),
    shape: 'dot',
  });
  assert.match(dot, /<circle /);
});

test('the same code gives the same file', () => {
  assert.equal(
    qrSvg(URL_, styleById('clean')),
    qrSvg(URL_, styleById('clean')),
  );
});

test('the file has a physical size for print, square, in millimetres', () => {
  const svg = qrSvg(URL_, styleById('clean'));
  assert.match(svg, /<svg [^>]*width="\d+mm" height="\d+mm"/);
});
