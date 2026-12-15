import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Giving's stylesheet (the Giving board's G1 on the ink scene, 15 Dec 2026). The
// dashboard layout links it on every dashboard page (route-css.test.mjs: no unused preload), so every
// rule sits under .dpg and today's Giving and every other page stay unchanged.

const NAME = 'dashboard-poster-giving.css';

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

test('every rule is scoped to .dpg (or the ink scene or dark theme around it)', () => {
  const all = rules();
  assert.ok(all.length > 0, 'the sheet has its rules');
  for (const { head } of all)
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-(scene='ink'|theme='dark')\] )?\.dpg(?![\w-])/,
        `"${selector}" is not under .dpg`,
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

test('every .dpg control is at least 44px tall', () => {
  for (const selector of [
    '.dpg .dpg-seg button',
    '.dpg .dpg-nav a',
    '.dpg .dpg-row-h button',
    '.dpg .dpg-rowlink',
    '.dpg .dpg-pill-ghost',
    '.dpg .dpgt-back',
    '.dpg .dpgt-pill-ghost',
    '.dpg .dp-pill.dpgt-sm',
    '.dpg .dpgt-inp',
    '.dpg .dp-pill.dpgs-block',
    '.dpg .dp-pill.dpgs-ghost',
    '.dpg .dp-pill.dpgs-sm',
    '.dpg .dpgs-inp',
    '.dpg .dpgs-failed .tm-button',
    '.dpg .dpgd-back',
    '.dpg .dp-pill.dpgd-pill',
    '.dpg .dp-pill.dpgr-sm',
    '.dpg .dpgk-back',
    '.dpg .dp-pill.dpgk-pill',
  ]) {
    const body = bodyOf(selector);
    const px = /min-height:\s*(\d+)px/.exec(body)?.[1];
    assert.ok(px && Number(px) >= 44, `${selector} min-height ${px}`);
  }
});

test('today’s components on the ink read the scene’s tokens; the Set up band keeps today’s', () => {
  const ink = bodyOf('.dpg .dpg-ink');
  assert.match(ink, /--text-primary:\s*var\(--fg\)/);
  assert.match(ink, /--surface-base:\s*var\(--card\)/);
  assert.match(ink, /--border-field:/);
  const base = bodyOf('.dpg .dpg-base');
  assert.doesNotMatch(base, /--text-primary/);
  assert.match(base, /--bg:\s*#f4f2ee/);
  assert.match(base, /--fg:\s*#0b0b0b/);
  // Full width without a sideways scroll: painted out by a shadow, clipped back to the sides.
  assert.match(base, /box-shadow:\s*0 0 0 100vmax var\(--bg\)/);
  assert.match(base, /clip-path:\s*inset\(0 -100vmax\)/);
});

test('the board’s values: the total, cards, the ink stamps and tape, the gift pills', () => {
  const big = bodyOf('.dpg .dpg-big');
  assert.match(big, /clamp\(64px, 16\.5vw, 250px\)/);
  assert.match(big, /font-weight:\s*600/);
  assert.match(big, /letter-spacing:\s*-0\.065em/);
  assert.match(big, /text-shadow:\s*none/);
  const card = bodyOf('.dpg .dpg-card');
  assert.match(card, /background:\s*var\(--card\)/);
  assert.match(card, /border-radius:\s*32px/);
  assert.match(card, /padding:\s*26px/);
  assert.match(
    bodyOf(".dps[data-scene='ink'] .dpg .dp-stamp:not(:nth-child(even))"),
    /background:\s*#7a32f9/,
  );
  assert.match(
    bodyOf(".dps[data-scene='ink'] .dpg .dp-tape"),
    /background:\s*#7a32f9/,
  );
  const pill = bodyOf('.dpg .dpg-pill');
  assert.match(pill, /background:\s*#fff/);
  assert.match(pill, /transform:\s*rotate\(var\(--r, 0deg\)\)/);
});

test('G3 Transactions: the base scene, light and dark, with the board’s fields, table and tags', () => {
  const root = bodyOf('.dpg.dpgt.dpgt.dp');
  // Today's components read the frame's tokens, so they follow the theme.
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(root, /--surface-base:\s*var\(--card\)/);
  // Under 4.5:1 on the frame's own: the board's base values.
  assert.match(root, /--ok:\s*#137a3f/);
  assert.match(root, /--warn:\s*#9a4405/);
  assert.match(root, /--dpgt-fld:\s*#8a857d/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg.dpgt.dpgt.dp");
  assert.match(dark, /--dpgt-fld:\s*#77736c/);
  assert.match(dark, /color-scheme:\s*dark/);
  const field = bodyOf('.dpg .dpgt-inp');
  assert.match(field, /border-radius:\s*16px/);
  assert.match(field, /box-shadow:\s*inset 0 0 0 1\.5px var\(--dpgt-fld\)/);
  assert.match(bodyOf('.dpg .dpgt-tag'), /height:\s*24px/);
  assert.match(bodyOf('.dpg .dpgt-tag-bad'), /color:\s*var\(--bad\)/);
  assert.match(bodyOf('.dpg .dpgt-tag-warn'), /color:\s*var\(--warn\)/);
  // The shared pill's white ring would vanish on cream: the scene's own colour instead.
  assert.match(
    bodyOf('.dpg.dpgt .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
});

test('G3 Transactions: a phone stacks each gift as a card, so the table never scrolls the page', () => {
  const all = blocks(read());
  const phone = all.filter((b) =>
    b.parents.some((p) => /max-width:\s*700px/.test(p)),
  );
  const rowRule = phone.find((b) =>
    b.head.split(',').some((s) => s.trim() === '.dpg .dpgt-table tbody tr'),
  );
  assert.ok(rowRule, 'the phone rule for a row');
  assert.match(rowRule.body, /display:\s*grid/);
  const label = phone.find((b) =>
    b.head
      .split(',')
      .some((s) => s.trim() === '.dpg .dpgt-table tbody td::before'),
  );
  assert.match(label.body, /content:\s*attr\(data-label\)/);
});

test('G6 Settlement: white pills on the purple, dark totals, clipped slips with the board’s tags', () => {
  const k = bodyOf('.dpg .dpgs-pill-k');
  assert.match(k, /background:\s*#fff/);
  assert.match(k, /color:\s*#7a32f9/);
  assert.match(bodyOf('.dpg .dpgs-kv'), /background:\s*#0b0b0b/);
  assert.match(
    bodyOf('.dpg .dpgs-paper'),
    /transform:\s*rotate\(var\(--r, 0deg\)\)/,
  );
  assert.match(bodyOf('.dpg .dpgs-tag-ok'), /color:\s*#137a3f/);
  assert.match(bodyOf('.dpg .dpgs-tag-warn'), /color:\s*#9a4405/);
  assert.match(bodyOf('.dpg .dpgs-tag-bad'), /color:\s*#c0262d/);
  // An error on the purple is white (red on purple is under 3:1).
  assert.match(bodyOf('.dpg .dpgs-morefail'), /color:\s*#fff/);
  // A phone never scrolls sideways: the slips' columns are never wider than the screen.
  assert.match(bodyOf('.dpg .dpgs-slips'), /minmax\(min\(230px, 100%\), 1fr\)/);
});

test('G6 withdraw sheet: the theme’s colours, light and dark, and a typed amount that reads as a field', () => {
  const light = bodyOf('.dpg .dpgs-sheet');
  assert.match(light, /--bg:\s*#f4f2ee/);
  assert.match(light, /--fg:\s*#0b0b0b/);
  assert.match(light, /--dpgs-fld:\s*#8a857d/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg .dpgs-sheet");
  assert.match(dark, /--bg:\s*#0b0b0b/);
  assert.match(dark, /--fg:\s*#ffffff/);
  assert.match(dark, /color-scheme:\s*dark/);
  // The purple pill ring would vanish on the sheet: the highlight instead.
  assert.match(
    bodyOf('.dpg .dpgs-sheet :focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
  const amount = bodyOf('.dpg .dpgs-amt');
  assert.match(amount, /border-bottom:\s*2px solid var\(--dpgs-fld\)/);
  assert.match(bodyOf('.dpg .dpgs-amt input'), /caret-color:\s*var\(--hl\)/);
  assert.match(
    bodyOf('.dpg .dpgs-amt:focus-within'),
    /border-bottom-color:\s*var\(--hl\)/,
  );
});

test('G4 Gift detail: the base scene, light and dark, and the gift on cream paper in either theme', () => {
  const root = bodyOf('.dpg.dpgd.dpgd.dp');
  // Today's components read the frame's tokens, so they follow the theme.
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(root, /--surface-base:\s*var\(--card\)/);
  // Under 4.5:1 on the frame's own: the board's base values.
  assert.match(root, /--mute:\s*#67635b/);
  assert.match(root, /--warn:\s*#9a4405/);
  assert.match(root, /--dpgd-fld:\s*#8a857d/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg.dpgd.dpgd.dp");
  assert.match(dark, /--dpgd-fld:\s*#77736c/);
  assert.match(dark, /color-scheme:\s*dark/);
  // The paper is a fixed material (board .gpaper): cream and ink, its own tokens, turned -1.2°.
  const paper = bodyOf('.dpg .dpgd-paper');
  assert.match(paper, /background:\s*#fffdf9/);
  assert.match(paper, /color:\s*#0b0b0b/);
  assert.match(paper, /--fg:\s*#0b0b0b/);
  assert.match(paper, /--warn:\s*#9a4405/);
  assert.match(paper, /border-radius:\s*3px/);
  assert.match(paper, /transform:\s*rotate\(-1\.2deg\)/);
  // The giant amount (12 Dec type rule) never outgrows the slip.
  const big = bodyOf('.dpg .dpgd-big');
  assert.match(big, /clamp\(64px, 11vw, 150px\)/);
  assert.match(big, /100cqi/);
  assert.match(big, /font-weight:\s*600/);
  assert.match(big, /text-shadow:\s*none/);
  assert.match(bodyOf('.dpg .dpgd-h1'), /container-type:\s*inline-size/);
  assert.match(bodyOf('.dpg .dpgd-tag'), /height:\s*24px/);
  // Download receipt: the board's base pill (.gbtns .pill), not the 56px poster-head one.
  assert.match(bodyOf('.dpg .dp-pill.dpgd-pill'), /height:\s*48px/);
  assert.match(bodyOf('.dpg .dpgd-tag-warn i'), /animation:\s*dp-blink/);
  assert.match(bodyOf('.dpg .dpgd-tag-bad'), /color:\s*var\(--bad\)/);
  assert.match(bodyOf('.dpg .dpgd-tag-warn'), /color:\s*var\(--warn\)/);
  assert.match(
    bodyOf('.dpg .dpgd-note'),
    /font-family:\s*var\(--font-dm-serif\)/,
  );
  // The shared pill's white ring would vanish on cream: the scene's own colour instead.
  assert.match(
    bodyOf('.dpg.dpgd .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
});

test('G4 Gift detail: the timeline’s lamps, done purple with a tick and the next one lit', () => {
  assert.match(
    bodyOf(".dpg .dpgd-steps [data-lamp='done'] .dpgd-lamp"),
    /background:\s*#7a32f9/,
  );
  assert.match(
    bodyOf(".dpg .dpgd-steps [data-lamp='now'] .dpgd-lamp"),
    /box-shadow:\s*inset 0 0 0 3px #7a32f9/,
  );
  assert.match(
    bodyOf('.dpg .dpgd-steps li::before'),
    /border-left:\s*2px dashed var\(--dpgd-fld\)/,
  );
  assert.match(
    bodyOf('.dpg .dpgd-lamp'),
    /box-shadow:\s*inset 0 0 0 2px var\(--dpgd-fld\)/,
  );
});

test('G5 Reports: the purple scene’s darker chip track, the papers, a Free lock that stays readable', () => {
  const root = bodyOf('.dpg.dpgr');
  // White on the frame's lighter track would fall under 4.5:1; the board's darker one instead.
  assert.match(root, /--chip:\s*rgba\(11, 11, 11, 0\.28\)/);
  assert.match(root, /--sub:\s*rgba\(255, 255, 255, 0\.9\)/);
  const word = bodyOf('.dpg .dpgr-word');
  assert.match(word, /clamp\(64px, 15vw, 230px\)/);
  assert.match(word, /font-weight:\s*500/);
  assert.match(word, /letter-spacing:\s*-0\.065em/);
  const doc = bodyOf('.dpg .dpgr-doc');
  assert.match(doc, /background:\s*#fffdf9/);
  // Straight, as the board's papers come to rest.
  assert.doesNotMatch(doc, /transform/);
  assert.match(bodyOf('.dpg .dpgr-docs'), /minmax\(min\(260px, 100%\), 1fr\)/);
  // Free: no opacity on the paper itself (its words would fall under 4.5:1); paper and clip fade.
  const lock = bodyOf('.dpg .dpgr-lock .dpgr-doc');
  assert.doesNotMatch(lock, /opacity/);
  assert.match(lock, /color-mix\(in srgb, #fffdf9 50%, #7a32f9\)/);
  assert.match(bodyOf('.dpg .dpgr-lock .dpgr-doc p'), /color:\s*#34312c/);
  assert.match(bodyOf('.dpg .dpgr-pro'), /font-size:\s*13px/);
  // The pill's white focus ring would vanish on paper.
  assert.match(
    bodyOf('.dpg .dpgr-doc .dp-pill:focus-visible'),
    /outline-color:\s*#0b0b0b/,
  );
});

test('G7 Gift receipt: the base scene, light and dark, the print pill at the board’s size, printed on A5', () => {
  const root = bodyOf('.dpg.dpgk.dpgk.dp');
  // Today's components read the frame's tokens, so they follow the theme.
  assert.match(root, /--text-primary:\s*var\(--fg\)/);
  assert.match(root, /--surface-base:\s*var\(--card\)/);
  assert.match(root, /--mute:\s*#67635b/);
  const dark = bodyOf(".dps[data-theme='dark'] .dpg.dpgk.dpgk.dp");
  assert.match(dark, /--mute:\s*#9a968f/);
  assert.match(dark, /color-scheme:\s*dark/);
  // Print or save as PDF: the board's base pill (.gbtns .pill.p), not the 56px poster-head one.
  assert.match(bodyOf('.dpg .dp-pill.dpgk-pill'), /height:\s*48px/);
  assert.match(
    bodyOf('.dpg.dpgk .dp-pill:focus-visible'),
    /outline:\s*3px solid var\(--hl\)/,
  );
  // Printing: the receipt on its own A5 page, as today's.
  const print = blocks(read()).filter((b) =>
    b.parents.some((p) => p.startsWith('@media print')),
  );
  assert.ok(
    print.some(
      (b) =>
        b.head === '.dpg .dpgk-sheet' &&
        /page:\s*gift-receipt-poster/.test(b.body),
    ),
  );
  assert.ok(
    print.some(
      (b) =>
        b.head === '@page gift-receipt-poster' && /size:\s*A5/.test(b.body),
    ),
  );
});
