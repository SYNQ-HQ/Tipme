import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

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

/** The declarations of `selector` in the top sheet, at the top level or inside `media`. */
function props(selector, media = null) {
  const found = blocks(read(SHEETS[0])).filter(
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
      map.set(
        d.slice(0, at).trim(),
        d
          .slice(at + 1)
          .trim()
          .replace(/\s+/g, ''),
      );
    }
  return map;
}

test('the hold circle is 230px, 210px on phones', () => {
  assert.equal(props('.dpw .dpw-hcirc').get('width'), '230px');
  assert.equal(props('.dpw .dpw-hcirc').get('height'), '230px');
  const phone = props('.dpw .dpw-hcirc', '@media (max-width: 860px)');
  assert.equal(phone.get('width'), '210px');
  assert.equal(phone.get('height'), '210px');
});

test('the giant amount is the reference size on phones and desktops', () => {
  assert.equal(
    props('.dpw .dpw-amt input').get('font-size'),
    'clamp(64px,14vw,200px)',
  );
  assert.equal(
    props('.dpw .dpw-amt input', '@media (min-width: 861px)').get('font-size'),
    'clamp(64px,10.5vw,156px)',
  );
});

test('chips are 44px targets, Continue 58px, the bank card radius 22px', () => {
  assert.equal(props('.dpw .dpw-chipbtn').get('min-height'), '44px');
  assert.equal(props('.dpw .dpw-continue').get('height'), '58px');
  assert.equal(props('.dpw .dpw-bank').get('border-radius'), '22px');
});

test('the hold bar is 62px, round, filled from the left by --h', () => {
  assert.equal(props('.dpw .dpw-hold').get('height'), '62px');
  assert.equal(props('.dpw .dpw-hold').get('border-radius'), '999px');
  assert.equal(
    props('.dpw .dpw-hold::before').get('transform'),
    'scaleX(var(--h,0))',
  );
});

test('the money act covers the page, black once it lands, still under reduced motion', () => {
  assert.equal(props('.dpw .dpw-act').get('position'), 'fixed');
  assert.equal(props('.dpw .dpw-act').get('z-index'), '110');
  assert.equal(props('.dpw .dpw-act.landed').get('background'), '#0b0b0b');
  const reduced = '@media (prefers-reduced-motion: reduce)';
  assert.equal(props('.dpw .dpw-stampx', reduced).get('animation'), 'none');
  assert.equal(props('.dpw .dpw-runner', reduced).get('animation'), 'none');
});
