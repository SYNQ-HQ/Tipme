import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The poster Home's stylesheet (plan 2026-12-12-dashboard-poster-home, Task 3). The dashboard layout
// links it on every dashboard page (route-css.test.mjs: no unused preload), so every rule sits under
// .dp and today's Home and every other page stay unchanged.

const css = readFileSync(
  new URL(
    '../src/components/dashboard-poster/dashboard-poster.css',
    import.meta.url,
  ),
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

const all = blocks(css);
const declarations = (body) =>
  body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(':');
      return [d.slice(0, at).trim(), d.slice(at + 1).trim()];
    });

test('every rule is scoped to .dp', () => {
  assert.ok(all.length > 20, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^\.dp(?![\w-])/,
        `"${selector}" is not under .dp`,
      );
  }
});

test('the giant number follows the 12 Dec type rule', () => {
  const giant = all.filter(
    ({ head, parents }) =>
      parents.length === 0 &&
      head.split(',').some((s) => s.trim() === '.dp .dp-giant'),
  );
  assert.ok(giant.length > 0, 'a .dp .dp-giant block');
  const props = new Map(giant.flatMap(({ body }) => declarations(body)));
  assert.equal(props.get('font-weight'), '600');
  assert.match(props.get('letter-spacing') ?? '', /^-0?\.065em$/);
  assert.match(props.get('line-height') ?? '', /^0?\.86$/);
  for (const { head, body } of all)
    if (/\.dp-giant/.test(head))
      assert.doesNotMatch(body, /text-shadow/, `${head} has a text-shadow`);
});

test('reduced motion stops every animation', () => {
  const reduced = all.filter(({ parents }) =>
    parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p)),
  );
  assert.ok(reduced.length > 0, 'a prefers-reduced-motion: reduce block');
  const stopped = reduced
    .filter(({ body }) =>
      declarations(body).some(([k, v]) => k === 'animation' && v === 'none'),
    )
    .flatMap(({ head }) => head.split(',').map((s) => s.trim()));
  for (const cls of ['dp-tape-track', 'dp-rv', 'dp-rl', 'dp-rr', 'dp-rs'])
    assert.ok(
      stopped.some((s) => new RegExp(`\\.${cls}(?![\\w-])`).test(s)),
      `.${cls} keeps animating under reduced motion`,
    );
  // Every animation in the sheet is one of those.
  const animated = all
    .filter(({ parents }) => parents.length === 0)
    .filter(({ body }) =>
      declarations(body).some(
        ([k, v]) =>
          (k === 'animation' || k === 'animation-name') && v !== 'none',
      ),
    )
    .flatMap(({ head }) => head.split(',').map((s) => s.trim()));
  for (const selector of animated)
    assert.ok(
      stopped.some((s) => selector.includes(s.replace(/^\.dp /, ''))),
      `${selector} animates and is not stopped under reduced motion`,
    );
});

test('the fonts come from the root layout, never a new font file', () => {
  assert.doesNotMatch(css, /@font-face|@import|fonts\.googleapis/);
  assert.match(css, /var\(--font-manrope\)/);
  assert.match(css, /var\(--font-dm-serif\)/);
});

const rule = (selector) =>
  new Map(
    all
      .filter(({ head, parents }) => parents.length === 0 && head === selector)
      .flatMap(({ body }) => declarations(body)),
  );

test('the hold lets the page scroll up and down on a phone', () => {
  assert.equal(rule('.dp .dp-hold').get('touch-action'), 'pan-y');
});

test('a long one-word first name wraps instead of being cut off', () => {
  assert.equal(rule('.dp .dp-hi').get('overflow-wrap'), 'anywhere');
});

test('the empty hint has no blinking dot (nothing is shown with it)', () => {
  assert.doesNotMatch(css, /dp-blink/);
});

/** Declarations of `selector` inside blocks nested in an at-rule whose head matches `at`. */
const ruleIn = (at, selector) =>
  new Map(
    all
      .filter(
        ({ head, parents }) =>
          parents.some((p) => at.test(p)) &&
          head.split(',').some((s) => s.trim() === selector),
      )
      .flatMap(({ body }) => declarations(body)),
  );
const NARROW = /^@media \(max-width: 860px\)$/;
const unquote = (v) => (v ?? '').replace(/'/g, '"').replace(/\s+/g, ' ');

// The reference's grid: the hanging notes beside the sentence. The coin pit is not a row of it: it
// is its own full-width section after the tapes and reminders (owner, 15 Dec 2026).
test('the Home grid is the reference’s, with no coin pit row', () => {
  const loud = rule('.dp .dp-loud');
  assert.equal(
    unquote(loud.get('grid-template-areas')),
    // 'setup' holds the raised setup steps on the first day (flow fixes #22): empty otherwise.
    '"top stage" "setup setup" "bal bal" "copy pile"',
  );
  assert.equal(
    loud.get('grid-template-columns'),
    'minmax(0, 1fr) minmax(0, 0.9fr)',
  );
  assert.equal(
    unquote(ruleIn(NARROW, '.dp .dp-loud').get('grid-template-areas')),
    // 'todo' is the add-bank to-do's row on a phone: empty, so no height, when nothing is in it.
    '"stage" "top" "todo" "setup" "bal" "copy" "pile"',
  );
});

test('pills are 56px with icons on a phone, 60px on a desktop', () => {
  assert.equal(rule('.dp .dp-pill').get('height'), '60px');
  const phone = ruleIn(NARROW, '.dp .dp-acts .dp-pill');
  // The reference's 56px, as a floor: a long label ("Add a bank account to withdraw") wraps on a
  // 320px phone instead of clipping.
  assert.equal(phone.get('min-height'), '56px');
  assert.equal(phone.get('flex'), '1 1 auto');
  assert.equal(rule('.dp .dp-pill svg').get('width'), '18px');
});

test('the sentence and greeting follow the type rule', () => {
  const say = rule('.dp .dp-say');
  assert.equal(say.get('font-weight'), '500');
  assert.equal(say.get('max-width'), '25ch');
  assert.match(say.get('letter-spacing') ?? '', /^-0?\.035em$/);
  const em = rule('.dp .dp-say em');
  assert.equal(em.get('font-weight'), '700');
  assert.equal(em.has('background'), false);
  const hi = rule('.dp .dp-hi');
  assert.equal(hi.get('font-weight'), '500');
  assert.equal(hi.get('font-size'), 'clamp(32px, 4vw, 54px)');
});

test('the 3D stage is the reference’s size, smaller and on top on a phone', () => {
  const stage = rule('.dp .dp-stage');
  assert.equal(stage.get('height'), 'min(44vh, 420px)');
  assert.equal(stage.get('min-height'), '260px');
  assert.equal(
    rule('.dp .dp-stage-slot').get('margin-bottom'),
    'clamp(-140px, -8vw, -40px)',
  );
  const phone = ruleIn(NARROW, '.dp .dp-stage');
  assert.equal(phone.get('height'), '230px');
  assert.equal(phone.get('min-height'), '0');
  assert.equal(
    ruleIn(NARROW, '.dp .dp-stage-slot').get('margin-bottom'),
    '-24px',
  );
  // The canvas never takes presses meant for the page under it.
  assert.equal(rule('.dp .dp-stage canvas').get('pointer-events'), 'none');
});

// Task 15: the three poster sheets together (Home, shell, lower half).
const sheet = (name) =>
  readFileSync(
    new URL(`../src/components/dashboard-poster/${name}`, import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
const SHEETS = [
  'dashboard-poster.css',
  'dashboard-poster-shell.css',
  'dashboard-poster-lower.css',
];
const every = SHEETS.flatMap((name) =>
  blocks(sheet(name)).map((b) => ({ ...b, sheet: name })),
);
const isReduced = (parents) =>
  parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));
const split = (head) => head.split(',').map((s) => s.trim());
/** A selector without its interaction states, so `a:hover`'s transition is stopped by `a`'s. */
const bare = (s) => s.replace(/:(hover|active|focus-visible|focus)\b/g, '');

test('reduced motion stops every animation in both sheets', () => {
  const stopped = (prop) =>
    new Set(
      every
        .filter(({ parents }) => isReduced(parents))
        .filter(({ body }) =>
          declarations(body).some(
            ([k, v]) => (k === prop || k === `${prop}-name`) && v === 'none',
          ),
        )
        .flatMap(({ head }) => split(head).map(bare)),
    );
  const stoppedAnimation = stopped('animation');
  const stoppedTransition = stopped('transition');
  const missing = [];
  for (const { head, body, parents, sheet: name } of every) {
    if (isReduced(parents) || head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    const props = declarations(body);
    const animates = props.some(
      ([k, v]) => (k === 'animation' || k === 'animation-name') && v !== 'none',
    );
    const transitions = props.some(
      ([k, v]) => k === 'transition' && v !== 'none',
    );
    for (const selector of split(head)) {
      if (animates && !stoppedAnimation.has(bare(selector)))
        missing.push(`${name}: ${selector} (animation)`);
      if (transitions && !stoppedTransition.has(bare(selector)))
        missing.push(`${name}: ${selector} (transition)`);
    }
  }
  assert.deepEqual(missing, [], 'these still move under reduced motion');
});

test('every .dp/.dps interactive class has min-height ≥ 44px', () => {
  const CLASSES = [
    '.dp-pill',
    '.dp-eye',
    '.dp-iconbtn', // the profile card's copy-link button
    '.dp-sw',
    '.dp-report',
    '.dp-trow',
    '.dps-tabs a',
    '.dps-icon',
    '.dps-me',
    '.dp-stkfab',
    '.dps-logo',
  ];
  for (const cls of CLASSES) {
    const tail = new RegExp(`${cls.replace(/[.]/g, '\\.')}$`);
    const sizes = every
      .filter(({ parents }) => parents.length === 0)
      .filter(({ head }) => split(head).some((s) => tail.test(s)))
      .flatMap(({ body }) => declarations(body))
      .filter(([k]) => k === 'min-height' || k === 'height')
      .map(([, v]) => Number.parseFloat(v));
    assert.ok(
      sizes.some((px) => px >= 44),
      `${cls} has no height or min-height of at least 44px (${sizes.join(', ') || 'none'})`,
    );
  }
});

test('focus rings: white on purple, brand purple on white and paper surfaces', () => {
  const ring = (selector) =>
    new Map(
      every
        .filter(({ head }) => split(head).includes(selector))
        .flatMap(({ body }) => declarations(body)),
    );
  const purple = ring('.dp :focus-visible');
  assert.equal(purple.get('outline'), '3px solid #fff');
  assert.equal(purple.get('outline-offset'), '4px');
  // The white surfaces with controls on them: the banners (their pill sits on white).
  for (const surface of ['.dp .dp-banner :focus-visible']) {
    const r = ring(surface);
    assert.equal(r.get('outline'), '3px solid #7a32f9', surface);
    assert.equal(r.get('outline-offset'), '4px', surface);
  }
});

test('the failed read is a black scene block', () => {
  const failed = rule('.dp .dp-failed');
  assert.equal(failed.get('background'), '#0b0b0b');
});

test('stickers sit below the phone tab bar, and tab labels never wrap', () => {
  const z = (selector) =>
    Number(
      new Map(
        every
          .filter(({ head }) => split(head).includes(selector))
          .flatMap(({ body }) => declarations(body)),
      ).get('z-index'),
    );
  const layer = z('.dps .dp-stklayer');
  const bar = z('.dps .dps-tabbar');
  assert.ok(layer < bar, `sticker layer z-index ${layer} ≥ tab bar ${bar}`);
  const tab = new Map(
    every
      .filter(
        ({ head, parents }) =>
          parents.length === 0 && head === '.dps .dps-tabs a',
      )
      .flatMap(({ body }) => declarations(body)),
  );
  // "My QR" stays on one line at 1280px beside the Test mode badge.
  assert.equal(tab.get('white-space'), 'nowrap');
});

test('section heads keep Manrope in their highlight (the site’s h2 em is serif)', () => {
  const em = new Map(
    every
      .filter(
        ({ head, parents }) =>
          parents.length === 0 && head === '.dp .dp-sech em',
      )
      .flatMap(({ body }) => declarations(body)),
  );
  assert.equal(em.get('font-family'), 'inherit');
  assert.equal(em.get('font-weight'), 'inherit');
});

test('the sticker bomb is styled by the frame’s sheet, so it shows on every poster screen', () => {
  const sticker = /\.dp-(stklayer|sbx|stkfab|shk)\b/;
  const home = all
    .filter(({ head }) => sticker.test(head))
    .map(({ head }) => head);
  assert.deepEqual(home, [], 'Home’s sheet (under .dp) has no sticker rules');
  const shell = every.filter(({ head }) => sticker.test(head));
  for (const selector of [
    '.dps .dp-stklayer',
    '.dps .dp-sbx',
    '.dps .dp-sbx.dp-in',
    '.dps .dp-sbx-word',
    '.dps .dp-stkfab',
    '.dps .dp-shk',
  ])
    assert.ok(
      shell.some(({ head }) => split(head).includes(selector)),
      `${selector} is in the frame's sheet`,
    );
});
