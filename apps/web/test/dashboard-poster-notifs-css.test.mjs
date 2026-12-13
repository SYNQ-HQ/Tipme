import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster notifications sheet's stylesheet (plan 2026-12-13-dashboard-small-screens-1, Task 5).
// The dashboard layout links it on every dashboard page, so every rule sits under .dpnt and no
// other page changes.

const SHEET = 'dashboard-poster-notifs.css';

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

test('every rule is scoped to .dpnt (or the dark frame around it)', () => {
  const all = blocks(read(SHEET));
  assert.ok(all.length > 0, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-theme='dark'\] )?\.dpnt(?![\w-])/,
        `"${selector}" is not under .dpnt`,
      );
  }
});

test('the sheet is imported only by the dashboard layout', () => {
  const hits = sources().filter((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').includes(
      SHEET,
    ),
  );
  assert.deepEqual(hits, ['app/dashboard/layout.tsx']);
});

/** The declarations of `selector`, at the top level. */
function props(selector) {
  const map = new Map();
  for (const { head, body, parents } of blocks(read(SHEET)))
    if (!parents.length && head.split(',').some((s) => s.trim() === selector))
      for (const d of body
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)) {
        const at = d.indexOf(':');
        map.set(d.slice(0, at).trim(), d.slice(at + 1).trim());
      }
  return map;
}

test('a row is the reference’s .nitem: 18px radius, a 38px black tile, the unread tint', () => {
  assert.equal(props('.dpnt .dpnt-item').get('border-radius'), '18px');
  assert.ok(
    Number.parseFloat(props('.dpnt .dpnt-item').get('min-height')) >= 44,
  );
  const tile = props('.dpnt .dpnt-ico');
  assert.equal(tile.get('width'), '38px');
  assert.equal(tile.get('height'), '38px');
  assert.equal(tile.get('border-radius'), '13px');
  assert.equal(tile.get('background'), 'var(--fg)');
  assert.equal(
    props('.dpnt .dpnt-item[data-unread]').get('background'),
    'var(--pl)',
  );
});

test('the sheet is light on root tokens, black under the dark frame', () => {
  assert.equal(props('.dpnt .dpnt-sheet').get('--bg'), '#f4f2ee');
  assert.equal(
    props(".dps[data-theme='dark'] .dpnt .dpnt-sheet").get('--bg'),
    '#0b0b0b',
  );
});

test('the bell’s dot is the reference’s 9px purple badge', () => {
  const dot = props('.dpnt .dpnt-dot');
  assert.equal(dot.get('width'), '9px');
  assert.equal(dot.get('background'), 'var(--p)');
});

test('rows are 16px apart (the sheet body’s gap) and the small text is the reference’s 12.5px', () => {
  assert.equal(props('.dpnt .dpnt-sheet .dpnt-list').get('gap'), '16px');
  assert.equal(props('.dpnt .dpnt-txt small').get('font-size'), '12.5px');
});

test('the hint link is a 44px tap target', () => {
  const link = props('.dpnt .dpnt-hint a');
  assert.ok(Number.parseFloat(link.get('min-height')) >= 44);
  assert.match(link.get('display'), /inline-(flex|block)/);
});

test('where a tap goes reads as a link: the sheet’s --hl, bold, the 12.5px small size', () => {
  const go = props('.dpnt .dpnt-txt .dpnt-go');
  assert.equal(go.get('color'), 'var(--hl)');
  assert.equal(go.get('font-weight'), '700');
  assert.equal(go.get('font-size'), '12.5px');
});
