import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster My QR's stylesheet (plan 2026-12-13-dashboard-qr-fidelity). The
// dashboard layout links them on every dashboard page (route-css.test.mjs: no unused preload), so
// every rule sits under .dpq and today's My QR and every other page stay unchanged.

const SHEETS = ['dashboard-poster-qr.css'];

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

test('every rule in the qr sheet is scoped to .dpq (or the dark frame around it)', () => {
  for (const name of SHEETS) {
    const all = blocks(read(name));
    assert.ok(all.length > 0, `${name} has its rules`);
    for (const { head, parents } of all) {
      if (head.startsWith('@')) continue;
      if (parents.some((p) => p.startsWith('@keyframes'))) continue;
      for (const selector of head.split(',').map((s) => s.trim()))
        assert.match(
          selector,
          /^(\.dps\[data-theme='dark'\] )?\.dpq(?![\w-])/,
          `${name}: "${selector}" is not under .dpq`,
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

const rule = (selector) =>
  blocks(read('dashboard-poster-qr.css')).filter(
    (b) => b.head === selector && b.parents.length === 0,
  );

test('every tap target is 44px or more (WCAG 2.2 target size)', () => {
  const height = (selector, property) => {
    const found = rule(selector);
    assert.ok(found.length > 0, `${selector} exists`);
    const match = new RegExp(`(?:^|;| )${property}: (\\d+)px`).exec(
      found[0].body,
    );
    assert.ok(match, `${selector} sets ${property}`);
    return Number(match[1]);
  };
  assert.ok(height('.dpq .dpq-pill', 'height') >= 44);
  assert.ok(height('.dpq .dpq-stylebtn', 'min-height') >= 44);
  assert.ok(height('.dpq .dpq-full-close', 'min-height') >= 44);
  // The follow-up controls: which link, the swatches, the lettering switch, the print sizes.
  assert.ok(height('.dpq .dpq-select', 'min-height') >= 44);
  assert.ok(height('.dpq .dpq-swbtn', 'min-height') >= 44);
  assert.ok(height('.dpq .dpq-swbtn', 'min-width') >= 44);
  assert.ok(height('.dpq .dpq-sw', 'min-height') >= 44);
  assert.ok(height('.dpq .dpq-segbtn', 'min-height') >= 44);
});

test('reduced motion stops the card, the pills and the pop', () => {
  const inside = blocks(read('dashboard-poster-qr.css')).filter((b) =>
    b.parents.some((p) => p.includes('prefers-reduced-motion')),
  );
  const heads = inside.map((b) => b.head).join(' | ');
  for (const part of ['.dpq-card', '.dpq-pill', '.dpq-full-q'])
    assert.ok(heads.includes(part), `${part} is handled`);
});

test('the full screen is hidden until it is full screen or the overlay is open', () => {
  assert.match(rule('.dpq .dpq-full')[0].body, /display: none/);
  const all = blocks(read('dashboard-poster-qr.css'));
  const shown = all.find((b) => b.head.includes('.dpq .dpq-full:fullscreen'));
  assert.ok(shown.head.includes(".dpq .dpq-full[data-open='true']"));
  assert.match(shown.body, /display: flex/);
  // The overlay (no browser full screen, e.g. iPhone Safari) covers the page.
  const overlay = all.find(
    (b) => b.head === ".dpq .dpq-full[data-open='true']",
  );
  assert.match(overlay.body, /position: fixed/);
  assert.match(overlay.body, /inset: 0/);
});
