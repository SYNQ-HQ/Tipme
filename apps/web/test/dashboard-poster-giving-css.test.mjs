import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { blocks, read, rules, sheets } from './giving-poster-css.mjs';

// The poster Giving's stylesheets (the Giving board, 15 Dec 2026), one per screen in
// components/dashboard-poster/giving/. The dashboard layout links them on every dashboard page
// (route-css.test.mjs: no unused preload), so every rule sits under .dpg and today's Giving and every
// other page stay unchanged. These rules hold for every sheet; each screen's own values are checked in
// its own dashboard-poster-giving-css-<screen>.test.mjs.

/** The shared base, linked first: the home's .dpg-* and Transactions' .dpgt-* pieces. */
const BASE = ['poster-giving-home.css', 'poster-giving-transactions.css'];

test('there are sheets, the shared base among them', () => {
  for (const name of BASE) assert.ok(sheets().includes(name), name);
  assert.ok(sheets().length > BASE.length);
});

test('every rule is scoped to .dpg (or the ink scene or dark theme around it)', () => {
  for (const name of sheets()) {
    const all = rules(name);
    assert.ok(all.length > 0, `${name} has its rules`);
    for (const { head } of all)
      for (const selector of head.split(',').map((s) => s.trim()))
        assert.match(
          selector,
          /^(\.dps\[data-(scene='ink'|theme='dark')\] )?\.dpg(?![\w-])/,
          `${name}: "${selector}" is not under .dpg`,
        );
  }
});

/**
 * Every sheet but the shared base holds only rules under its own screen's class (.dpgd, .dpgk, ...),
 * one class per sheet, never another's. So their order in the layout cannot change the cascade, and
 * a new screen goes in alphabetically.
 */
test('every later screen’s sheet keeps to its own class', () => {
  const owners = new Map();
  for (const name of sheets().filter((n) => !BASE.includes(n))) {
    const classes = new Set();
    for (const { head } of rules(name))
      for (const selector of head.split(',').map((s) => s.trim())) {
        const own = [...selector.matchAll(/\.(dpg[a-z]+)(?![a-z])/g)].map(
          (m) => m[1],
        );
        assert.ok(own.length > 0, `${name}: "${selector}" has no own class`);
        for (const c of own) classes.add(c);
      }
    assert.equal(classes.size, 1, `${name}: ${[...classes].join(', ')}`);
    const [own] = classes;
    assert.ok(!owners.has(own), `${own} in ${owners.get(own)} and ${name}`);
    owners.set(own, name);
  }
  assert.ok(!owners.has('dpgt'), 'Transactions’ class belongs to the base');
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

test('each sheet is imported only by the dashboard layout', () => {
  const files = sources().map((file) => ({
    file,
    text: readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'),
  }));
  for (const name of sheets())
    assert.deepEqual(
      files.filter(({ text }) => text.includes(name)).map(({ file }) => file),
      ['app/dashboard/layout.tsx'],
      name,
    );
});

test('the layout links every sheet once: the shared base first, then the rest alphabetically', () => {
  const layout = readFileSync(
    new URL('../src/app/dashboard/layout.tsx', import.meta.url),
    'utf8',
  );
  const linked = [
    ...layout.matchAll(
      /^import '@\/components\/dashboard-poster\/giving\/([\w-]+\.css)';$/gm,
    ),
  ].map((m) => m[1]);
  const rest = sheets().filter((n) => !BASE.includes(n));
  assert.deepEqual(linked, [...BASE, ...rest]);
});

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('reduced motion stops every animation and transition, in the same sheet', () => {
  for (const name of sheets()) {
    const all = blocks(read(name));
    const moving = all.filter(
      (b) =>
        !b.head.startsWith('@') &&
        !inReduced(b) &&
        /(^|;|\s)(animation|transition)(-[a-z]+)?:\s*(?!none)[^\s;]/.test(
          b.body,
        ),
    );
    for (const b of moving) {
      const stopped = all.filter(
        (r) =>
          inReduced(r) &&
          r.head
            .split(',')
            .some((s) => b.head.split(',').some((t) => s.trim() === t.trim())),
      );
      for (const k of ['animation', 'transition'].filter((k) =>
        new RegExp(`(^|;|\\s)${k}(-[a-z]+)?:\\s*(?!none)[^\\s;]`).test(b.body),
      ))
        assert.ok(
          stopped.some((r) => new RegExp(`${k}:\\s*none`).test(r.body)),
          `${name}: "${b.head}" has ${k} but no reduced-motion ${k}: none`,
        );
    }
  }
});
