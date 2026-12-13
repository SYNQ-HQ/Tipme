import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Tips' two stylesheets (plan 2026-12-13-dashboard-tips-fidelity, Task 1). The
// dashboard layout links them on every dashboard page (route-css.test.mjs: no unused preload), so
// every rule sits under .dpt and today's Tips and every other page stay unchanged.

const SHEETS = ['dashboard-poster-tips.css', 'dashboard-poster-tips-sheet.css'];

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

test('every rule in both tips sheets is scoped to .dpt (or the dark frame around it)', () => {
  for (const name of SHEETS) {
    const all = blocks(read(name));
    assert.ok(all.length > 0, `${name} has its rules`);
    for (const { head, parents } of all) {
      if (head.startsWith('@')) continue;
      if (parents.some((p) => p.startsWith('@keyframes'))) continue;
      for (const selector of head.split(',').map((s) => s.trim()))
        assert.match(
          selector,
          /^(\.dps\[data-theme='dark'\] )?\.dpt(?![\w-])/,
          `${name}: "${selector}" is not under .dpt`,
        );
    }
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

test('both sheets are imported only by the dashboard layout', () => {
  const files = sources();
  for (const name of SHEETS) {
    const hits = files.filter((file) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').includes(
        name,
      ),
    );
    assert.deepEqual(hits, ['app/dashboard/layout.tsx'], name);
  }
});

// Task 6: reduced motion, 44px targets, keyboard focus.

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('reduced motion stops every animation and transition in both tips sheets', () => {
  const all = SHEETS.flatMap((name) =>
    blocks(read(name)).map((b) => ({ ...b, name })),
  );
  const moving = all.filter(
    (b) =>
      !b.head.startsWith('@') &&
      !inReduced(b) &&
      /(^|;|\s)(animation|transition)(-[a-z]+)?:\s*(?!none)[^\s;]/.test(b.body),
  );
  assert.ok(moving.length > 0, 'the sheets do move something');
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
        `${b.name}: "${b.head}" has ${k} but no reduced-motion ${k}: none`,
      );
  }
  // The hover tilt and scale: under reduced motion a hovered card stays at its lean.
  assert.ok(
    all.some(
      (r) =>
        inReduced(r) &&
        r.head === '.dpt .dpt-wall .dpt-card:hover' &&
        /transform:\s*rotate\(var\(--r\)\)/.test(r.body),
    ),
    'a hovered wall card does not tilt or scale',
  );
});

test('every .dpt interactive class is at least 44px tall', () => {
  const all = blocks(read('dashboard-poster-tips.css')).filter(
    (b) => !b.head.startsWith('@'),
  );
  for (const cls of [
    '.dpt .dpt-chipbtn',
    '.dpt .dpt-seg button',
    '.dpt .dpt-csv',
    '.dpt .dpt-more',
    '.dpt .dpt-card',
    '.dpt .dpt-retry',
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
  // The sheet's close button is the shell's, 44px.
  const shell = readFileSync(
    new URL(
      '../src/components/dashboard-poster/dashboard-poster-shell.css',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(shell, /\.dps \.dps-icon,[^{]*\{[^}]*min-width:\s*44px/);
});

test('keyboard focus is a 3px purple ring (white in the dark sheet), 4px away', () => {
  const feed = blocks(read('dashboard-poster-tips.css')).find((b) =>
    b.head.split(',').some((s) => s.trim() === '.dpt :focus-visible'),
  );
  assert.ok(feed, 'one .dpt :focus-visible rule covers the lilac scene');
  assert.match(feed.body, /outline:\s*3px solid #7a32f9/i);
  assert.match(feed.body, /outline-offset:\s*4px/);
  const sheet = blocks(read('dashboard-poster-tips-sheet.css'));
  const dark = sheet.find(
    (b) => b.head === ".dps[data-theme='dark'] .dpt .dpt-sheet :focus-visible",
  );
  assert.match(dark.body, /outline-color:\s*#ffffff/i);
});

test('the sheet body keeps every child at its own height (a tall tip must scroll, not squash the buttons)', () => {
  const rule = blocks(read('dashboard-poster-tips-sheet.css')).find((b) =>
    b.head.split(',').some((s) => s.trim() === '.dpt .dpt-sheet .dps-sb > *'),
  );
  assert.ok(rule, 'a rule for the body children');
  assert.match(rule.body, /flex-shrink:\s*0/);
});

test('the lilac scene gives the page root (.dp) its tokens, so Tips is lilac with black text', () => {
  const shell = readFileSync(
    new URL(
      '../src/components/dashboard-poster/dashboard-poster-shell.css',
      import.meta.url,
    ),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  const block = blocks(shell).find((b) =>
    b.head
      .split(',')
      .some((s) => s.trim() === ".dps[data-scene='lilac'] .dp"),
  );
  assert.ok(block, "the shell has a .dps[data-scene='lilac'] .dp rule");
  assert.match(block.body, /--bg:\s*#e9ddff/);
  assert.match(block.body, /--fg:\s*#0b0b0b/);
  assert.match(block.body, /--chip:\s*rgba\(11, 11, 11, 0\.08\)/);
});
