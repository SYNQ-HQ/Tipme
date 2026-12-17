import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Pro's stylesheet (SCREENS §14). The dashboard layout links it on every dashboard
// page (route-css.test.mjs: no unused preload), so every rule sits under .dppro and every other
// page stays unchanged.

const SHEETS = ['dashboard-poster-pro.css'];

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

test('every rule in the pro sheet is scoped to .dppro (or the dark frame around it)', () => {
  for (const name of SHEETS) {
    const all = blocks(read(name));
    assert.ok(all.length > 0, `${name} has its rules`);
    for (const { head, parents } of all) {
      if (head.startsWith('@')) continue;
      if (parents.some((p) => p.startsWith('@keyframes'))) continue;
      for (const selector of head.split(',').map((s) => s.trim()))
        assert.match(
          selector,
          /^(\.dps\[data-theme='dark'\] )?\.dppro(?![\w-])/,
          `${name}: "${selector}" is not under .dppro`,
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

test('the sheet is imported only by the dashboard layout', () => {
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

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('reduced motion stops every transition in the pro sheet and keeps a hovered stamp at its lean', () => {
  const all = blocks(read('dashboard-poster-pro.css'));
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
    assert.ok(
      stopped.some((r) => /transition:\s*none/.test(r.body)),
      `"${b.head}" has a transition but no reduced-motion transition: none`,
    );
  }
  assert.ok(
    all.some(
      (r) =>
        inReduced(r) &&
        r.head === '.dppro .dppro-stamp:hover' &&
        /transform:\s*rotate\(var\(--r\)\)/.test(r.body),
    ),
    'a hovered stamp does not tilt flat or grow',
  );
});

test('the checkout key is at least 44px tall', () => {
  const key = blocks(read('dashboard-poster-pro.css')).find(
    (b) => b.head === '.dppro .dppro-go',
  );
  assert.ok(key, 'a rule for the key');
  const heights = [
    ...key.body.matchAll(/(?:^|;|\s)min-height:\s*(\d+)px/g),
  ].map((m) => Number(m[1]));
  assert.ok(heights.some((h) => h >= 44));
});

test('the sheet has its own purple focus ring, white in the dark theme', () => {
  const all = blocks(read('dashboard-poster-pro.css'));
  const light = all.find(
    (b) => b.head === '.dppro .dppro-sheet :focus-visible',
  );
  assert.match(light.body, /outline:\s*3px solid #7a32f9/i);
  const dark = all.find(
    (b) =>
      b.head === ".dps[data-theme='dark'] .dppro .dppro-sheet :focus-visible",
  );
  assert.match(dark.body, /outline-color:\s*#ffffff/i);
});

test('the poster Pro is on the purple scene (sceneFor) and the page root takes Home’s tokens', () => {
  const base = readFileSync(
    new URL(
      '../src/components/dashboard-poster/dashboard-poster.css',
      import.meta.url,
    ),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  const root = blocks(base).find((b) => b.head === '.dp');
  assert.match(root.body, /--bg:\s*#7a32f9/);
  assert.match(root.body, /--fg:\s*#ffffff/);
});
