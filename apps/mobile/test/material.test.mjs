import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Android's colours (src/ui/theme.ts): whatever words stand on, they can be read, light and dark.
const file = readFileSync(
  new URL('../src/ui/theme.ts', import.meta.url),
  'utf8',
);
const PURPLE = '#7a32f9';
function look(name) {
  const start = file.indexOf(`const ${name}: Colors = {`);
  assert.notEqual(start, -1, `${name} is there`);
  const body = file
    .slice(start, file.indexOf('};', start))
    .replaceAll('BRAND.purple', `'${PURPLE}'`);
  return Object.fromEntries(
    [...body.matchAll(/(\w+): '(#[0-9a-f]{6})'/g)].map((m) => [m[1], m[2]]),
  );
}
const part = (hex, at) => {
  const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const light = (hex) =>
  0.2126 * part(hex, 1) + 0.7152 * part(hex, 3) + 0.0722 * part(hex, 5);
const between = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/** Words on what they stand on. */
const WORDS = [
  ['ink', ['ground', 'bar', 'high', 'top', 'tile', 'tileOn', 'floating']],
  ['cardInk', ['card', 'raised', 'sheet', 'ground']],
  ['cardQuiet', ['ground', 'card', 'raised', 'sheet', 'high', 'bar', 'top']],
  ['sheetInk', ['sheet', 'sheetTile']],
  ['sheetQuiet', ['sheet', 'sheetTile']],
  ['link', ['ground', 'card', 'raised', 'sheet', 'high']],
  ['sheetLink', ['sheet', 'sheetTile']],
  ['mainInk', ['main']],
  ['onInk', ['on']],
  ['fillInk', ['fill']],
  ['lilacInk', ['lilac', 'chosen']],
  ['lilacQuiet', ['lilac']],
  ['chosenQuiet', ['chosen']],
  ['faceInk', ['face']],
  ['bad', ['ground', 'card', 'raised', 'sheet', 'high']],
  ['good', ['ground', 'card', 'raised', 'sheet']],
  ['badInk', ['bad']],
  ['goodInk', ['good']],
];
for (const name of ['light', 'dark']) {
  const c = look(name);
  test(`Android's ${name} words can be read on what they stand on`, () => {
    for (const [words, grounds] of WORDS)
      for (const ground of grounds) {
        assert.ok(c[words] && c[ground], `${words} and ${ground} are colours`);
        const ratio = between(c[words], c[ground]);
        assert.ok(
          ratio >= 4.5,
          `${words} on ${ground}: ${ratio.toFixed(2)} to 1`,
        );
      }
  });
  test(`the edge of a ${name} box to type in, and of a switch that is off, can be seen`, () => {
    for (const ground of ['ground', 'sheet', 'card', 'top'])
      assert.ok(
        between(c.edge, c[ground]) >= 3,
        `edge on ${ground}: ${between(c.edge, c[ground]).toFixed(2)}`,
      );
  });
}
