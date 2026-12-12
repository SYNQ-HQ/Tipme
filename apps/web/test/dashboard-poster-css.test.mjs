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

test('the Home grid is the reference’s', () => {
  const loud = rule('.dp .dp-loud');
  assert.equal(
    unquote(loud.get('grid-template-areas')),
    '"top stage" "bal bal" "copy pile"',
  );
  assert.equal(
    loud.get('grid-template-columns'),
    'minmax(0, 1fr) minmax(0, 0.9fr)',
  );
  assert.equal(
    unquote(ruleIn(NARROW, '.dp .dp-loud').get('grid-template-areas')),
    '"stage" "top" "bal" "copy" "pile"',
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
