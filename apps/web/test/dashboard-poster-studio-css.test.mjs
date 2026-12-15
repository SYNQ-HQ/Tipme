import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Page Studio's stylesheet (reference every-screen.html #/studio). The dashboard layout
// links it on every dashboard page (route-css.test.mjs: no unused preload), so every rule sits
// under .dpsd and today's Page Studio and every other page stay unchanged.

const SHEETS = ['dashboard-poster-studio.css'];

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

const sources = (dir = new URL('../src/', import.meta.url), base = '') => {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const url = new URL(entry, dir);
    if (statSync(url).isDirectory())
      out.push(...sources(new URL(`${entry}/`, dir), `${base}${entry}/`));
    else if (/\.(tsx?|mjs|css)$/.test(entry)) out.push(`${base}${entry}`);
  }
  return out;
};

const all = () =>
  blocks(read(SHEETS[0])).filter((b) => !b.head.startsWith('@'));
const rule = (selector) =>
  blocks(read(SHEETS[0])).find((b) =>
    b.head.split(',').some((s) => s.trim() === selector),
  );

test('every rule in the studio sheet is scoped to .dpsd (or the dark frame around it)', () => {
  const found = blocks(read(SHEETS[0]));
  assert.ok(found.length > 0, 'the sheet has its rules');
  for (const { head, parents } of found) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-theme='dark'\] )?\.dpsd(?![\w-])/,
        `"${selector}" is not under .dpsd`,
      );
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

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('reduced motion stops every animation and transition in the studio sheet', () => {
  const found = blocks(read(SHEETS[0]));
  const moving = found.filter(
    (b) =>
      !b.head.startsWith('@') &&
      !inReduced(b) &&
      /(^|;|\s)(animation|transition)(-[a-z]+)?:\s*(?!none)[^\s;]/.test(b.body),
  );
  assert.ok(moving.length > 0, 'the sheet does move something');
  for (const b of moving) {
    const stopped = found.filter(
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

test('every .dpsd control is at least 44px tall', () => {
  for (const cls of [
    '.dpsd .dpsd-pill',
    '.dpsd .dpsd-seg button',
    '.dpsd .dpsd-swatches button',
    '.dpsd .dpsd-covers button',
    '.dpsd .dpsd-tabs button',
    '.dpsd .dpsd-inp',
  ]) {
    const heights = all()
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

test('the phone is the reference .ph: 54px corners, 12px black bezel, tilted -2deg', () => {
  const ph = rule('.dpsd .dpsd-ph');
  assert.ok(ph, 'a .dpsd-ph rule');
  assert.match(ph.body, /border-radius:\s*54px/);
  assert.match(ph.body, /padding:\s*12px/);
  assert.match(ph.body, /background:\s*#0b0b0b/);
  assert.match(ph.body, /transform:\s*rotate\(-2deg\)/);
});

test('the thank-you card has the reference’s three looks: paper, violet, night', () => {
  assert.match(rule('.dpsd .dpsd-tycard').body, /background:\s*#fffdf9/i);
  assert.match(
    rule(".dpsd .dpsd-tycard[data-style='violet']").body,
    /background:\s*#7a32f9/i,
  );
  assert.match(
    rule(".dpsd .dpsd-tycard[data-style='night']").body,
    /background:\s*#0b0b0b/i,
  );
});

test('keyboard focus is a 3px purple ring, 4px away', () => {
  const focus = rule('.dpsd :focus-visible');
  assert.ok(focus, 'one .dpsd :focus-visible rule');
  assert.match(focus.body, /outline:\s*3px solid #7a32f9/i);
  assert.match(focus.body, /outline-offset:\s*4px/);
});

test('a Publish wipes the phone in purple, and not under reduced motion', () => {
  const found = blocks(read(SHEETS[0]));
  const w = rule('.dpsd .dpsd-wipe');
  assert.ok(w, 'a .dpsd-wipe rule');
  assert.match(w.body, /animation:\s*dpsd-wipe/);
  assert.ok(
    found.some(
      (b) =>
        b.parents.some((p) => p === '@keyframes dpsd-wipe') &&
        /clip-path/.test(b.body),
    ),
    'the wipe keyframes move a clip-path',
  );
  assert.ok(
    found.some(
      (b) =>
        b.head === '.dpsd .dpsd-wipe' &&
        b.parents.some((p) => p.includes('prefers-reduced-motion')) &&
        /display:\s*none/.test(b.body),
    ),
    'reduced motion hides the wipe',
  );
});

test('the check line is serif, the live line sits under the phone, cover names sit on a dark pill', () => {
  assert.match(
    rule('.dpsd .dpsd-serif')?.body ?? '',
    /font-family:\s*var\(--font-dm-serif\)/,
  );
  assert.ok(rule('.dpsd .dpsd-live-line'), 'a .dpsd-live-line rule');
  assert.match(
    rule('.dpsd .dpsd-cv-name').body,
    /background:\s*rgba\(0, 0, 0, 0\.6\d?\)/,
  );
});

test('the hand-drawn phone is gone: the real preview sits in the frame', () => {
  assert.doesNotMatch(read(SHEETS[0]), /\.dpsd-pch|\.dpsd-pcard|\.dpsd-pgo/);
  assert.match(
    rule('.dpsd .dpsd-phs .pst-frame__screen')?.body ?? '',
    /box-shadow:\s*none/,
  );
});

// Owner, 13 Dec: "a real phone". The page is drawn unscaled at the screen's size (studio-phone);
// the frame adds the dynamic island and the side buttons, keeping the black bezel, 54px corners
// and -2deg tilt. Desktop is a laptop: its screen on a base.
test('the phone has a dynamic island and side buttons; desktop is a laptop on a base', () => {
  const island = rule('.dpsd .dpsd-island');
  assert.ok(island, 'a .dpsd-island rule');
  assert.match(island.body, /position:\s*absolute/);
  assert.match(island.body, /border-radius:\s*999px/);
  assert.match(island.body, /background:\s*#0b0b0b/);
  assert.match(island.body, /pointer-events:\s*none/);
  const ph = rule('.dpsd .dpsd-ph');
  assert.match(ph.body, /position:\s*relative/);
  assert.match(ph.body, /border-radius:\s*54px/);
  assert.match(ph.body, /rotate\(-2deg\)/);
  for (const side of ['.dpsd .dpsd-ph::before', '.dpsd .dpsd-ph::after']) {
    const b = rule(side);
    assert.ok(b, side);
    assert.match(b.body, /position:\s*absolute/);
  }
  const laptop = rule(".dpsd .dpsd-ph[data-device='desktop']::after");
  assert.ok(laptop, 'the laptop base');
  // The wrapper takes the column's width, so the phone can measure the room it has.
  assert.match(rule('.dpsd .dpsd-phwrap').body, /align-self:\s*stretch/);
});
