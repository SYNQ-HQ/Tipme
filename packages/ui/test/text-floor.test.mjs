import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// UI-15: the 13 px floor (owner, 8 Dec 2026) is guarded in the web app's CSS, but not here, and two
// marks people read were left under it: the Pro badge (12 px) and the ledger stamp (11 px), whose
// word is the state and is read aloud. A slip's round stamp is decoration (aria-hidden; the title
// says it) drawn in a fixed disc, so it keeps its size, like the web app's named miniatures.
const css = await readFile(
  new URL('../src/components.css', import.meta.url),
  'utf8',
);

/** The declarations of the first rule whose selector is exactly `selector`. */
function block(selector) {
  const at = css.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, `${selector} not found`);
  return css.slice(at, css.indexOf('}', at));
}

const px = (value) =>
  value.endsWith('rem')
    ? Number.parseFloat(value) * 16
    : Number.parseFloat(value);

/** The font size a rule sets, in px, from `font-size` or the `font` shorthand. */
function fontSize(declarations) {
  if (/font-size:\s*var\(--text-xs\)/.test(declarations)) return 13;
  const own = /font-size:\s*([\d.]+(?:rem|px))/.exec(declarations);
  if (own) return px(own[1]);
  const short = /\bfont:\s*\d+\s+([\d.]+(?:rem|px))/.exec(declarations);
  if (short) return px(short[1]);
  if (/\bfont:\s*\d+\s+var\(--text-xs\)/.test(declarations)) return 13;
  return null;
}

test('the Pro badge and the ledger stamp are at least 13 px', () => {
  for (const selector of ['.tm-pro-badge', '.tm-stamp']) {
    const size = fontSize(block(selector));
    assert.ok(size !== null && size >= 13, `${selector} is ${size} px`);
  }
});
