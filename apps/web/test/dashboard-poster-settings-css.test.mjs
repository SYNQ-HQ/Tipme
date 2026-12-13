import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Settings' stylesheet (SCREENS.md §8). The dashboard layout links it on every dashboard
// page (route-css.test.mjs: no unused preload), so every rule sits under .dpst and today's Settings
// and every other page stay unchanged.

const NAME = 'dashboard-poster-settings.css';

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

test('every rule in the settings sheet is scoped to .dpst (or the dark frame around it)', () => {
  const all = blocks(read(NAME));
  assert.ok(all.length > 0, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-theme='dark'\] )?\.dpst(?![\w-])/,
        `"${selector}" is not under .dpst`,
      );
  }
});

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

test('the sheet is imported only by the dashboard layout', () => {
  const hits = sources().filter((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').includes(
      NAME,
    ),
  );
  assert.deepEqual(hits, ['app/dashboard/layout.tsx']);
});

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('reduced motion stops every animation and transition in the settings sheet', () => {
  const all = blocks(read(NAME));
  const moving = all.filter(
    (b) =>
      !b.head.startsWith('@') &&
      !inReduced(b) &&
      /(^|;|\s)(animation|transition)(-[a-z]+)?:\s*(?!none)[^\s;]/.test(b.body),
  );
  assert.ok(moving.length > 0, 'the sheet does move something');
  for (const b of moving) {
    const stopped = all.filter(
      (r) =>
        inReduced(r) &&
        r.head
          .split(',')
          .some((s) => b.head.split(',').some((t) => s.trim() === t.trim())),
    );
    const kinds = ['animation', 'transition'].filter((k) =>
      new RegExp(`(^|;|\\s)${k}(-[a-z]+)?:\\s*(?!none)[^\\s;]`).test(b.body),
    );
    for (const k of kinds)
      assert.ok(
        stopped.some((r) => new RegExp(`${k}:\\s*none`).test(r.body)),
        `"${b.head}" has ${k} but no reduced-motion ${k}: none`,
      );
  }
});

test('the section links, pills, fields and switches are at least 44px', () => {
  const all = blocks(read(NAME)).filter((b) => !b.head.startsWith('@'));
  for (const cls of [
    '.dpst .dpst-nav a',
    '.dpst.dp .tm-button',
    '.dpst.dp .dpst-pill',
    '.dpst.dp .tm-input',
    '.dpst.dp .tip-remember',
  ]) {
    const heights = all
      .filter((b) => b.head.split(',').some((s) => s.trim() === cls))
      .flatMap((b) =>
        [...b.body.matchAll(/(?:^|;|\s)(?:min-)?height:\s*(\d+)px/g)].map((m) =>
          Number(m[1]),
        ),
      );
    assert.ok(
      heights.some((h) => h >= 44),
      `${cls} has a height of 44px or more`,
    );
  }
});

test('each part is a 32px card with a 20px title (SCREENS.md §8)', () => {
  const all = blocks(read(NAME));
  const card = all.find((b) =>
    b.head
      .split(',')
      .some((s) => s.trim() === '.dpst.dp .settings-section.tm-card'),
  );
  assert.ok(card, 'a card rule');
  assert.match(card.body, /border-radius:\s*32px/);
  const title = all.find((b) => b.head === '.dpst.dp .settings-section h3');
  assert.match(title.body, /font-size:\s*20px/);
});

test('a destructive pill is red-tinted, and saving shows as a toast that leaves', () => {
  const all = blocks(read(NAME));
  const danger = all.find((b) =>
    b.head.split(',').some((s) => s.trim() === '.dpst.dp .dpst-pill-danger'),
  );
  assert.match(danger.body, /background:\s*var\(--badbg\)/);
  assert.match(danger.body, /color:\s*var\(--bad\)/);
  const toast = all.find(
    (b) => b.head === '.dpst.dp .settings-saved:not(:empty)' && !inReduced(b),
  );
  assert.match(toast.body, /position:\s*fixed/);
  assert.match(toast.body, /animation:\s*dpst-toast/);
});

test('keyboard focus is a 3px purple ring, 4px away (lighter purple in the dark)', () => {
  const all = blocks(read(NAME));
  const ring = all.find((b) => b.head === '.dpst :focus-visible');
  assert.match(ring.body, /outline:\s*3px solid #7a32f9/i);
  assert.match(ring.body, /outline-offset:\s*4px/);
  const dark = all.find(
    (b) => b.head === ".dps[data-theme='dark'] .dpst :focus-visible",
  );
  assert.match(dark.body, /outline-color:\s*#b58cff/i);
});
