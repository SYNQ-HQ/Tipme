import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { givingLook } from '../src/lib/giving/giving-look-css.ts';

// TipMe Giving, Task 10: the dashboard's look preview renders the giving page itself (the same
// `.giving-public[data-look]` root and tokens) inside a div. Every rule that reads the page from the
// document (the canvas colour, the logo-only header, the hidden footer) must name the public page's
// <main>, or opening the Look section would restyle the dashboard around it.
const sheet = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('every document-level rule about a giving page names its <main>', () => {
  let seen = 0;
  for (const path of ['components/giving/giving.css', 'app/globals.css']) {
    const css = sheet(path);
    for (const match of css.matchAll(/:has\(\s*([^\s:]*giving-public)/g)) {
      seen += 1;
      assert.equal(match[1], 'main.giving-public', `${path}: ${match[0]}`);
    }
  }
  assert.ok(seen >= 7, `${seen} rules`);
});

test('the look’s own chrome rule reads only the page’s <main> too', () => {
  for (const style of ['classic', 'journal', 'stage']) {
    const { css } = givingLook({ style, accent: null }, 'Grace Assembly');
    for (const match of css.matchAll(/:has\(([^:\s]*giving-public)/g))
      assert.equal(match[1], 'main.giving-public', style);
  }
});
