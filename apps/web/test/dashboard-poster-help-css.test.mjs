import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Get help's stylesheet (plan 2026-12-13-dashboard-small-screens-1, batch 1).
// The dashboard layout links it on every dashboard page, so every rule sits under .dph and no
// other page changes.

const SHEET = 'dashboard-poster-help.css';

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

test('every rule is scoped to .dph (or the dark frame around it)', () => {
  const all = blocks(read(SHEET));
  assert.ok(all.length > 0, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-theme='dark'\] )?\.dph(?![\w-])/,
        `"${selector}" is not under .dph`,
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

test('the mail link is a 44px tap target', () => {
  const link = props('.dph .dph-mail a');
  assert.ok(Number.parseFloat(link.get('min-height')) >= 44);
  assert.match(link.get('display'), /inline-(flex|block)/);
});

test("pages on the frame's own scene (Get help, Lost) take the frame's colours, not Home's purple", () => {
  const block = blocks(read('dashboard-poster-shell.css')).find((b) =>
    b.head.split(',').some((s) => s.trim() === '.dps:not([data-scene]) .dp'),
  );
  assert.ok(block, 'the shell has a .dps:not([data-scene]) .dp rule');
  for (const token of [
    '--bg',
    '--fg',
    '--sub',
    '--mute',
    '--line',
    '--chip',
    '--hl',
    '--pbtn',
    '--pl',
  ])
    assert.match(
      block.body,
      new RegExp(`${token}:\\s*inherit`),
      `${token} comes from the frame`,
    );
});
