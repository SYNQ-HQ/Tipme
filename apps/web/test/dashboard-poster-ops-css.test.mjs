import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The admin in the poster style (plan 2026-12-14-ops-poster-shell). The ops layout links this sheet
// on every admin page, so every rule sits under .dps (the poster frame's <main>, drawn only while
// the dashboard_poster switch is on): with the switch off nothing here applies.

const css = readFileSync(
  new URL(
    '../src/components/dashboard-poster/dashboard-poster-ops.css',
    import.meta.url,
  ),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Every style rule's selector list, outside @keyframes. */
function selectors(text) {
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      stack.push(text.slice(start, i).trim().replace(/\s+/g, ' '));
      start = i + 1;
    } else if (text[i] === '}') {
      const head = stack.pop();
      if (
        head &&
        !head.startsWith('@') &&
        !stack.some((s) => s.startsWith('@keyframes'))
      )
        found.push(head);
      start = i + 1;
    }
  }
  return found;
}

test('every rule of the admin sheet sits under .dps', () => {
  const loose = selectors(css)
    // Commas inside :is() and :not() belong to the selector, not the list.
    .flatMap((head) => head.replace(/\([^)]*\)/g, '()').split(','))
    .map((s) => s.trim())
    .filter((s) => !s.startsWith('.dps'));
  assert.deepEqual(loose, []);
});

test('the admin strip says what the reference says, on black with a purple Admin pill', () => {
  assert.match(css, /\.dps \.ops-dps-strip \{[^}]*background: #0b0b0b;/);
  assert.match(css, /\.dps \.ops-dps-strip strong \{[^}]*background: #7a32f9;/);
});

test('a page not yet redesigned keeps the site’s light colours on a white card', () => {
  assert.match(css, /\.dps \.ops-dps-page \{[^}]*background: #ffffff;/);
});
