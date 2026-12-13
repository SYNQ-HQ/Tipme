import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Business's stylesheet (the reference's #/business on the ink scene). The dashboard
// layout links it on every dashboard page (route-css.test.mjs: no unused preload), so every rule
// sits under .dpb and today's Business and every other page stay unchanged.

const NAME = 'dashboard-poster-business.css';

const read = () =>
  readFileSync(
    new URL(`../src/components/dashboard-poster/${NAME}`, import.meta.url),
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

const rules = () =>
  blocks(read()).filter(
    (b) =>
      !b.head.startsWith('@') &&
      !b.parents.some((p) => p.startsWith('@keyframes')),
  );

/** The body of the rule whose selector list holds `selector` exactly. */
const bodyOf = (selector) =>
  rules()
    .filter((b) => b.head.split(',').some((s) => s.trim() === selector))
    .map((b) => b.body)
    .join(' ');

test('every rule is scoped to .dpb (or the dark frame or the ink scene around it)', () => {
  const all = rules();
  assert.ok(all.length > 0, 'the sheet has its rules');
  for (const { head } of all)
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-(theme='dark'|scene='ink')\] )?\.dpb(?![\w-])/,
        `"${selector}" is not under .dpb`,
      );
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

test('reduced motion stops every animation and transition in the sheet', () => {
  const all = blocks(read());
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
    for (const k of ['animation', 'transition'].filter((k) =>
      new RegExp(`(^|;|\\s)${k}(-[a-z]+)?:\\s*(?!none)[^\\s;]`).test(b.body),
    ))
      assert.ok(
        stopped.some((r) => new RegExp(`${k}:\\s*none`).test(r.body)),
        `"${b.head}" has ${k} but no reduced-motion ${k}: none`,
      );
  }
});

test('every .dpb control is at least 44px tall', () => {
  for (const selector of [
    '.dpb .dpb-link',
    '.dpb.dp .tm-button',
    '.dpb.dp .tm-input',
    '.dpb .dpb-retry',
  ]) {
    const body = bodyOf(selector);
    const px = /min-height:\s*(\d+)px/.exec(body)?.[1];
    assert.ok(px && Number(px) >= 44, `${selector} min-height ${px}`);
  }
});

test('today’s sections read the poster’s tokens, so they follow the ink scene', () => {
  const body = bodyOf('.dpb.dp');
  assert.match(body, /--text-primary:\s*var\(--fg\)/);
  assert.match(body, /--surface-base:\s*var\(--card\)/);
  assert.match(body, /--text-tertiary:\s*var\(--mute\)/);
  assert.match(body, /--border-field:/);
});

test('the reference’s values: table card, place cards, cards, the ink stamps and tape', () => {
  // .tent (reference 754): white paper, a dashed cut line 10px out.
  const tent = bodyOf('.dpb .dpb-tent');
  assert.match(tent, /background:\s*#fff\b/);
  assert.match(tent, /outline:\s*1\.5px dashed rgba\(11, 11, 11, 0\.35\)/);
  assert.match(tent, /outline-offset:\s*10px/);
  // .loc (797): cream paper, 3px corners, 40px for the clip.
  const loc = bodyOf('.dpb .dpb-loc');
  assert.match(loc, /background:\s*#fffdf9/);
  assert.match(loc, /border-radius:\s*3px/);
  assert.match(loc, /margin-top:\s*40px/);
  // .card (110, poster 440): the scene's card, 32px corners, 26px in.
  const card = bodyOf('.dpb .dpb-card');
  assert.match(card, /background:\s*var\(--card\)/);
  assert.match(card, /border-radius:\s*32px/);
  assert.match(card, /padding:\s*26px/);
  // On ink, the black stamps and the tape turn purple (575–577).
  assert.match(
    bodyOf(".dps[data-scene='ink'] .dpb .dp-stamp:not(:nth-child(even))"),
    /background:\s*#7a32f9/,
  );
  assert.match(
    bodyOf(".dps[data-scene='ink'] .dpb .dp-tape"),
    /background:\s*#7a32f9/,
  );
  // The giant count (.lbig 520, html.ltype 803).
  const big = bodyOf('.dpb .dpb-big');
  assert.match(big, /font-size:\s*clamp\(64px, 16\.5vw, 250px\)/);
  assert.match(big, /font-weight:\s*600/);
  // "Open up." (.lword 572 at the reference's inline clamp(56px,10vw,160px), html.ltype 804).
  const word = bodyOf('.dpb .dpb-word');
  assert.match(word, /font-size:\s*clamp\(56px, 10vw, 160px\)/);
  assert.match(word, /font-weight:\s*500/);
});

test('fix round: the sample band, the SENT stamp (still under reduced motion), the burst, the logo tile', () => {
  // The "Sample" band lies across the create card's code (C1).
  const band = bodyOf('.dpb .dpb-sample');
  assert.match(band, /position:\s*absolute/);
  assert.match(band, /transform:\s*translate\(-50%, -50%\) rotate\(-12deg\)/);
  assert.match(band, /background:\s*#0b0b0b/);
  // The stamp slams like Withdraw's (dpw-stampx), and stands still under reduced motion.
  assert.match(bodyOf('.dpb .dpb-stampx'), /animation:\s*dpb-slam/);
  const still = blocks(read()).filter(
    (b) =>
      inReduced(b) &&
      b.head.split(',').some((s) => s.trim() === '.dpb .dpb-stampx'),
  );
  assert.ok(
    still.some(
      (b) =>
        /animation:\s*none/.test(b.body) && /opacity:\s*0\.95/.test(b.body),
    ),
    'the stamp shows its end state at once',
  );
  // The burst's canvas covers the screen and never takes a tap.
  const canvas = bodyOf('.dpb .dpb-burst');
  assert.match(canvas, /position:\s*fixed/);
  assert.match(canvas, /pointer-events:\s*none/);
  // The logo tile is the reference's avatar (.av 68): 40px round, purple, white initial.
  const logo = bodyOf('.dpb .dpb-logo');
  assert.match(logo, /width:\s*40px/);
  assert.match(logo, /border-radius:\s*50%/);
});

test('round 3: the giant naira’s ₦ (.lbig .cur 521, html.ltype 806)', () => {
  const cur = bodyOf('.dpb .dpb-cur');
  assert.match(cur, /font-family:\s*inherit/);
  assert.match(cur, /font-weight:\s*600/);
  assert.match(cur, /font-size:\s*0\.46em/);
  assert.match(cur, /vertical-align:\s*0\.7em/);
  assert.match(cur, /letter-spacing:\s*0\b/);
  assert.match(cur, /margin-right:\s*0\.08em/);
  assert.match(cur, /text-shadow:\s*none/);
});

test('round 4: the tip count under the giant naira (owner, 13 Dec), in the number’s face', () => {
  const count = bodyOf('.dpb .dpb-count');
  assert.match(count, /font-weight:\s*600/);
  assert.match(count, /font-variant-numeric:\s*tabular-nums/);
  assert.match(count, /text-shadow:\s*none/);
});

test('place money: a stamp is a button that looks like the stamp; the place head', () => {
  const button = bodyOf('.dpb button.dp-stamp');
  assert.match(button, /font:\s*inherit/);
  assert.match(button, /border:\s*0/);
  assert.match(button, /text-align:\s*left/);
  assert.match(button, /cursor:\s*pointer/);
  assert.match(
    bodyOf('.dpb button.dp-stamp:focus-visible'),
    /outline:\s*3px solid/,
  );
  const head = bodyOf('.dpb .dpb-placehd');
  assert.match(head, /margin:\s*0 0 18px/);
});
