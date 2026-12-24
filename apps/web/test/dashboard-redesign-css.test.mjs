import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The redesigned dashboard's stylesheets (owner, 24 Dec 2026), behind dashboard_redesign. The
// dashboard layout links them on every dashboard page, so every rule sits under .dr, the new
// frame's <main>: with the switch off, or on a screen not rebuilt yet, nothing here applies.

const FOLDER = new URL(
  '../src/components/dashboard-redesign/',
  import.meta.url,
);
const SHEETS = readdirSync(FOLDER).filter((f) => f.endsWith('.css'));
const read = (name) =>
  readFileSync(new URL(name, FOLDER), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Splits at the commas outside brackets. */
function selectors(head) {
  const out = [''];
  let depth = 0;
  for (const ch of head) {
    if ('(['.includes(ch)) depth += 1;
    if (')]'.includes(ch)) depth -= 1;
    if (ch === ',' && depth === 0) out.push('');
    else out[out.length - 1] += ch;
  }
  return out.map((s) => s.trim().replace(/\s+/g, ' '));
}

/** Every rule's selector list, with the at-rules around it. */
function heads(css) {
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < css.length; i += 1)
    if (css[i] === '{') {
      const head = css.slice(start, i).split(';').at(-1).trim();
      found.push({ head, parents: stack.slice() });
      stack.push(head);
      start = i + 1;
    } else if (css[i] === '}') {
      stack.pop();
      start = i + 1;
    }
  return found;
}

function sources(dir = new URL('../src/', import.meta.url), base = '') {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const url = new URL(entry, dir);
    if (statSync(url).isDirectory())
      out.push(...sources(new URL(`${entry}/`, dir), `${base}${entry}/`));
    else if (/\.(tsx?|mjs|css)$/.test(entry)) out.push(`${base}${entry}`);
  }
  return out;
}

test('every rule sits under .dr, or is a guarded document rule about it', () => {
  assert.ok(SHEETS.length > 0);
  for (const sheet of SHEETS)
    for (const { head, parents } of heads(read(sheet))) {
      if (head.startsWith('@')) continue;
      if (parents.some((p) => p.startsWith('@keyframes'))) continue;
      for (const selector of selectors(head))
        assert.match(
          selector,
          /^(:where\(\.dr\)|\.dr)(?![\w-])|^html:has\( ?\.dr(?![\w-])/,
          `${sheet}: "${selector}" is not under .dr`,
        );
    }
});

test('its keyframes carry its own prefix, so none replaces another sheet’s', () => {
  for (const sheet of SHEETS)
    for (const { head } of heads(read(sheet)))
      if (head.startsWith('@keyframes')) assert.match(head, /^@keyframes dr-/);
});

test('each sheet is linked once, by the dashboard layout', () => {
  for (const sheet of SHEETS) {
    const hits = sources().filter((file) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').includes(
        `/${sheet}`,
      ),
    );
    assert.deepEqual(hits, ['app/dashboard/layout.tsx'], sheet);
  }
});

test('no text is smaller than 13px', () => {
  for (const sheet of SHEETS)
    for (const [, size] of read(sheet).matchAll(/font-size:\s*([\d.]+)px/g))
      assert.ok(Number(size) >= 13, `${sheet}: ${size}px`);
});

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('page and card text pass 4.5 to 1 in all three looks', () => {
  const css = read('dashboard-redesign.css');
  const tokens = (selector) => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at >= 0, selector);
    return Object.fromEntries(
      [
        ...css
          .slice(at, css.indexOf('}', at))
          .matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/g),
      ].map((m) => [m[1], m[2]]),
    );
  };
  const base = tokens('.dr');
  for (const look of ['purple', 'light', 'dark']) {
    const t = {
      ...base,
      ...(look === 'purple' ? {} : tokens(`.dr[data-look='${look}']`)),
    };
    for (const [ink, ground] of [
      ['dr-ink', 'dr-ground'],
      ['dr-card-ink', 'dr-card'],
      ['dr-card-quiet', 'dr-card'],
      ['dr-on-ink', 'dr-on'],
      ['dr-main-ink', 'dr-main'],
      ['dr-sheet-ink', 'dr-sheet'],
      ['dr-sheet-quiet', 'dr-sheet'],
      ['dr-sheet-link', 'dr-sheet'],
      ['dr-link', 'dr-card'],
    ])
      assert.ok(
        contrast(t[ink], t[ground]) >= 4.5,
        `${look}: ${ink} on ${ground} is ${contrast(t[ink], t[ground]).toFixed(2)}`,
      );
  }
});
