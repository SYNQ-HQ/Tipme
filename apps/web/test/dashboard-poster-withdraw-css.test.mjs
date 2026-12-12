import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, test } from 'node:test';

// The poster Withdraw's two stylesheets (plan 2026-12-12-dashboard-withdraw-fidelity, Task 1). The
// dashboard layout links them on every dashboard page (route-css.test.mjs: no unused preload), so
// every rule sits under .dpw and today's Withdraw and every other page stay unchanged.

const SHEETS = [
  'dashboard-poster-withdraw.css',
  'dashboard-poster-withdraw-lower.css',
];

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

test('every rule in both withdraw sheets is scoped to .dpw', () => {
  for (const name of SHEETS) {
    const all = blocks(read(name));
    assert.ok(all.length > 0, `${name} has its rules`);
    for (const { head, parents } of all) {
      if (head.startsWith('@')) continue;
      if (parents.some((p) => p.startsWith('@keyframes'))) continue;
      for (const selector of head.split(',').map((s) => s.trim()))
        assert.match(
          selector,
          /^\.dpw(?![\w-])/,
          `${name}: "${selector}" is not under .dpw`,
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

// Builder B's lower sheet (Tasks 5 and 6): state compositions, the add-bank sheet, the cards row.
describe('the lower sheet', () => {
  /** The declarations of `selector` in the lower sheet, at the top level or inside `media`. */
  const lowerProps = (selector, media = null) => {
    const found = blocks(read(SHEETS[1])).filter(
      ({ head, parents }) =>
        head.split(',').some((s) => s.trim() === selector) &&
        (media === null
          ? parents.length === 0
          : parents.some(
              (p) => p.replace(/\s+/g, '') === media.replace(/\s+/g, ''),
            )),
    );
    const map = new Map();
    for (const { body } of found)
      for (const d of body
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)) {
        const at = d.indexOf(':');
        map.set(d.slice(0, at).trim(), d.slice(at + 1).trim());
      }
    return map;
  };
  const REDUCED = '@media (prefers-reduced-motion: reduce)';

  test('an amber tag’s dot blinks, and stops for reduced motion', () => {
    assert.match(
      lowerProps('.dpw .dpw-tag-warn .dpw-dot').get('animation') ?? '',
      /^dpw-blink 1\.4s ease-in-out infinite$/,
    );
    assert.equal(
      lowerProps('.dpw .dpw-tag-warn .dpw-dot', REDUCED).get('animation'),
      'none',
    );
    assert.match(read(SHEETS[1]), /@keyframes dpw-blink/);
  });

  test('the add-bank sheet’s fields are the reference’s .inp, its keys 48px pills', () => {
    const field = lowerProps('.dpw .dpw-sheet .tm-input');
    assert.equal(field.get('height'), '50px');
    assert.equal(field.get('border-radius'), '16px');
    const key = lowerProps('.dpw .dpw-sheet .tm-button');
    assert.equal(key.get('min-height'), '48px');
    assert.equal(key.get('border-radius'), '999px');
  });

  test('the cards row is three columns, one on phones', () => {
    assert.equal(
      lowerProps('.dpw .dpw-side').get('grid-template-columns'),
      'repeat(3, minmax(0, 1fr))',
    );
    assert.equal(
      lowerProps('.dpw .dpw-side', '@media (max-width: 860px)').get(
        'grid-template-columns',
      ),
      '1fr',
    );
  });

  test('the history: 40px bank avatars, a 44px Show more, the tape 34px below and 84px above', () => {
    const avatar = lowerProps('.dpw .dpw-wav');
    assert.equal(avatar.get('width'), '40px');
    assert.equal(avatar.get('height'), '40px');
    assert.equal(lowerProps('.dpw .dpw-more').get('min-height'), '44px');
    const tape = lowerProps('.dpw .dpw-tapegap .dp-tape');
    assert.equal(tape.get('margin-top'), '34px');
    assert.equal(tape.get('margin-bottom'), '84px');
  });

  test('the state action is a 58px pill no wider than 520px', () => {
    const pill = lowerProps('.dpw .dpw-act');
    assert.equal(pill.get('height'), '58px');
    assert.equal(pill.get('max-width'), '520px');
  });
});
