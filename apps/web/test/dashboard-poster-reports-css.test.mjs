import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Reports' stylesheet (weekly report and monthly recap, every-screen.html #/week and
// #/month). The dashboard layout links it on every dashboard page (route-css.test.mjs: no unused
// preload), so every rule sits under .dpr and today's reports and every other page stay unchanged.

const SHEET = 'dashboard-poster-reports.css';

const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (name) =>
  strip(
    readFileSync(
      new URL(`../src/components/dashboard-poster/${name}`, import.meta.url),
      'utf8',
    ),
  );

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

const rule = (all, head) =>
  all.find((b) => b.head.split(',').some((s) => s.trim() === head));

test('every rule is scoped to .dpr (or the dark frame or the ink scene around it)', () => {
  const all = blocks(read(SHEET));
  assert.ok(all.length > 0, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-(theme='dark'|scene='ink')\] )?\.dpr(?![\w-])/,
        `"${selector}" is not under .dpr`,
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
      SHEET,
    ),
  );
  assert.deepEqual(hits, ['app/dashboard/layout.tsx']);
});

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('reduced motion stops every animation and transition in the sheet', () => {
  const all = blocks(read(SHEET));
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

test('the sheet’s buttons and the card switch are at least 44px tall', () => {
  const all = blocks(read(SHEET)).filter((b) => !b.head.startsWith('@'));
  for (const cls of ['.dpr .dpr-sheet .dpr-btn']) {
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
  // The switch is the poster's 44px .dp-sw (dashboard-poster-lower.css).
  const lower = read('dashboard-poster-lower.css');
  assert.match(lower, /\.dp \.dp-sw \{[^}]*height:\s*44px/);
});

test('the share card is the reference’s 4:5-wide clipped paper, tilted −2deg; black on the month', () => {
  const all = blocks(read(SHEET));
  const card = rule(all, '.dpr .dpr-card');
  assert.ok(card, 'a rule for the card');
  assert.match(card.body, /width:\s*min\(300px,\s*100%\)/);
  assert.match(card.body, /transform:\s*rotate\(-2deg\)/);
  assert.match(card.body, /background:\s*#7a32f9/i);
  const month = rule(all, '.dpr .dpr-card.dpr-k');
  assert.match(month.body, /background:\s*#0b0b0b/i);
  // The drawn card inside is the shared 4:5 image (owner, 13 Dec), its heart drawn in.
  const canvas = rule(all, '.dpr .dpr-card canvas');
  assert.match(canvas.body, /aspect-ratio:\s*4\s*\/\s*5/);
  assert.equal(rule(all, '.dpr .dpr-card .dp-stk'), undefined);
});

test('the sheet sits on the page’s own light tokens (the reference’s cream), black in the dark theme', () => {
  const all = blocks(read(SHEET));
  assert.match(rule(all, '.dpr .dpr-sheet').body, /--bg:\s*#f4f2ee/i);
  assert.match(
    rule(all, ".dps[data-theme='dark'] .dpr .dpr-sheet").body,
    /--bg:\s*#0b0b0b/i,
  );
});

test('on the ink scene the black stamps and the tape turn purple (reference 575–577)', () => {
  const all = blocks(read(SHEET));
  const stamp = rule(
    all,
    ".dps[data-scene='ink'] .dpr .dp-stamp:not(:nth-child(even))",
  );
  assert.ok(stamp, 'the ink stamp rule');
  assert.match(stamp.body, /background:\s*#7a32f9/i);
  const tape = rule(all, ".dps[data-scene='ink'] .dpr .dp-tape");
  assert.match(tape.body, /background:\s*#7a32f9/i);
});

test('the ink scene gives the page root (.dp) its tokens, so a month is black with white text', () => {
  const shell = read('dashboard-poster-shell.css');
  const block = blocks(shell).find((b) =>
    b.head.split(',').some((s) => s.trim() === ".dps[data-scene='ink'] .dp"),
  );
  assert.ok(block, 'the ink scene names .dp');
  assert.match(block.body, /--bg:\s*#0b0b0b/i);
  assert.match(block.body, /--fg:\s*#ffffff/i);
  assert.match(block.body, /--hl:\s*#b58cff/i);
  assert.match(
    shell,
    /html:has\(\s*\.dps\[data-scene='ink'\][\s\S]*?\)\s*\{\s*background:\s*#0b0b0b/,
  );
});

test('the sheet is exempt from crisp-text and the reports folder sets its amounts in Manrope, as the other poster screens', () => {
  const crisp = readFileSync(
    new URL('./crisp-text.test.mjs', import.meta.url),
    'utf8',
  );
  assert.match(crisp, /dashboard-poster-reports\\\.css/);
  const font = readFileSync(
    new URL('./money-font.test.mjs', import.meta.url),
    'utf8',
  );
  assert.match(font, /'components\/dashboard-poster\/reports\/'/);
});

test('on the ink scene the purple stamps’ label and small line are full white (≈5.7:1, not 4.2:1 at .8)', () => {
  const all = blocks(read(SHEET));
  for (const part of ['span', 'small']) {
    const r = rule(
      all,
      `.dps[data-scene='ink'] .dpr .dp-stamp:not(:nth-child(even)) ${part}`,
    );
    assert.ok(r, `a rule for the ink stamp ${part}`);
    assert.match(r.body, /opacity:\s*1(?![\d.])/);
  }
});

test('the week’s Day by day block and the month’s Week by week card have their rules', () => {
  const all = blocks(read(SHEET));
  assert.ok(rule(all, '.dpr .dpr-days'), 'Day by day');
  assert.match(rule(all, '.dpr .dpr-weeks').body, /border-radius:\s*40px/);
});

test('a money value inside a stamp keeps the stamp value’s size, weight and strength (the .dp-stamp span rule must not shrink it)', () => {
  const all = blocks(read(SHEET)).filter((b) => !b.head.startsWith('@'));
  const money = rule(all, '.dpr .dp-stamp b .money');
  assert.ok(money, 'a rule for the money inside a stamp value');
  assert.match(money.body, /font-size:\s*inherit/);
  assert.match(money.body, /font-weight:\s*inherit/);
  assert.match(money.body, /opacity:\s*1/);
});

test('the giant total uses the reference’s .lbig size on a wide screen (16.5vw, 250px at most), and still shrinks to fit', () => {
  const all = blocks(read(SHEET)).filter((b) => !b.head.startsWith('@'));
  const giant = rule(all, '.dpr .dp-giant');
  assert.ok(giant, 'a rule for the giant total');
  assert.match(giant.body, /clamp\(\s*64px,\s*16\.5vw,\s*250px\s*\)/);
  assert.match(giant.body, /var\(--dp-room\)\s*\/\s*var\(--dp-fit/);
  // Phones keep the shared 19vw size: the rule sits in a min-width media query.
  const wide = blocks(read(SHEET)).find(
    (b) =>
      b.head === '.dpr .dp-giant' &&
      b.parents.some((p) => /min-width:\s*861px/.test(p)),
  );
  assert.ok(wide, 'the 16.5vw size applies from 861px up only');
});
