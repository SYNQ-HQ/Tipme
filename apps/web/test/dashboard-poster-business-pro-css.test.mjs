import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The Business Pro sheet (board BP1 and BP2, owner 22 Dec 2026). The dashboard layout links it on
// every dashboard page, so each rule names its own .dpbz piece and every other page stays unchanged.

const SHEETS = ['dashboard-poster-business-pro.css'];

const read = (name) =>
  readFileSync(
    new URL(`../src/components/dashboard-poster/${name}`, import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');

/** Every block in the sheet: { head, body, parents }, body without nested blocks. */
function blocks(text) {
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      stack.push({
        head: text.slice(start, i).trim().replace(/\s+/g, ' '),
        bodyStart: i + 1,
      });
      start = i + 1;
    } else if (text[i] === '}') {
      const open = stack.pop();
      let body = '';
      let depth = 0;
      for (const ch of text.slice(open.bodyStart, i)) {
        if (ch === '{') depth += 1;
        if (depth === 0) body += ch;
        if (ch === '}') depth -= 1;
      }
      found.push({
        head: open.head,
        body: body.replace(/\s+/g, ' ').trim(),
        parents: stack.map((s) => s.head),
      });
      start = i + 1;
    }
  }
  return found;
}

/** Every source file under src/, as a path relative to src/. */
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

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('every rule in the sheet names a Business Pro piece', () => {
  for (const { head, parents } of blocks(read(SHEETS[0]))) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    // Commas inside :is() or :has() are not between selectors.
    for (const selector of head.split(/,(?![^(]*\))/))
      assert.match(selector, /\.dpbz(?![a-z])/, `"${selector.trim()}"`);
  }
});

test('the sheet is imported only by the dashboard layout', () => {
  const hits = sources().filter((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').includes(
      SHEETS[0],
    ),
  );
  assert.deepEqual(hits, ['app/dashboard/layout.tsx']);
});

test('loading is a light tint with a faint glow, and stands still under reduced motion', () => {
  const all = blocks(read(SHEETS[0]));
  const tint = all.find((b) => b.head === '.dpbz .dpbz-ld i');
  // Owner, 22 Dec 2026: the dark placeholder was too heavy.
  assert.match(tint.body, /background:\s*rgba\(255, 255, 255, 0\.13\)/);
  const glow = all.find(
    (b) => b.head === '.dpbz .dpbz-ld i::after' && !inReduced(b),
  );
  assert.match(glow.body, /rgba\(255, 255, 255, 0\.13\)/);
  assert.match(glow.body, /animation:\s*dpbz-glow/);
  const still = all.find(
    (b) => b.head === '.dpbz .dpbz-ld i::after' && inReduced(b),
  );
  assert.match(still.body, /animation:\s*none/);
});

test('everything pressed is at least 44px tall', () => {
  const all = blocks(read(SHEETS[0]));
  for (const head of [
    '.dpbz .dpbz-back',
    '.dpbz-slip .dpbz-slip-pill',
    '.dpbz .dpbz-chk',
  ]) {
    const rule = all.find((b) => b.head === head);
    assert.ok(rule, head);
    const height = rule.body.match(/min-height:\s*(\d+)px/);
    assert.ok(height && Number(height[1]) >= 44, head);
  }
});

test('a short Plan screen keeps its footer at the bottom of the screen', () => {
  const all = blocks(read(SHEETS[0]));
  const page = all.find((b) => b.head === '.dps .dps-view > .dpbz');
  assert.match(page.body, /flex:\s*1 0 auto/);
});
