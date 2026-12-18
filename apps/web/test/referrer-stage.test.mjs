import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Ops → Referrals → a referrer: the Stage select and the line or empty state under it (owner
// approved 18 Dec 2026, board F2). TSX transpiled into a cache folder inside the app, as in
// referrals-dashboard.test.mjs, then rendered to HTML; the handlers are called from the element tree.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = new URL(
  '../node_modules/.cache/referrer-stage-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
const transpile = (source) =>
  ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
writeFileSync(
  new URL('referral-stages.mjs', out),
  transpile(
    readFileSync(
      new URL('../src/lib/referral-stages.ts', import.meta.url),
      'utf8',
    ),
  ),
);
writeFileSync(
  new URL('referrer-stage.mjs', out),
  transpile(
    readFileSync(
      new URL('../src/app/ops/referrals/referrer-stage.tsx', import.meta.url),
      'utf8',
    ).replace("'@/lib/referral-stages'", "'./referral-stages.mjs'"),
  ),
);
const { StageSelect, StageNote } = await import(
  new URL('referrer-stage.mjs', out)
);
const { renderToStaticMarkup } = require('react-dom/server');
const { createElement } = require('react');

// Rows as the API sends them: each with its stage. The second First tip one is excluded: it stays
// under its stage.
const ROWS = [
  { stage: 'signed_up', excluded: false },
  { stage: 'first_tip', excluded: false },
  { stage: 'first_tip', excluded: true },
  { stage: 'qualified', excluded: false },
];
const text = (markup) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
/** Every element in a tree a hook-free component returns, depth first. */
function* walk(node) {
  if (Array.isArray(node)) for (const n of node) yield* walk(n);
  else if (node && typeof node === 'object' && 'props' in node) {
    yield node;
    yield* walk(node.props.children);
  }
}
const props = (over = {}) => ({
  id: 'st',
  rows: ROWS,
  pick: 'all',
  onPick: () => {},
  selectRef: { current: null },
  ...over,
});

test('Stage lists every stage in full words with its count, labelled and described', () => {
  const markup = renderToStaticMarkup(createElement(StageSelect, props()));
  assert.match(markup, /<label for="st-stage">Stage<\/label>/);
  assert.match(
    markup,
    /<p id="st-stage-hint" class="tm-hint">By the furthest stage reached\. Changes the list at once\.<\/p>/,
  );
  assert.match(markup, /aria-describedby="st-stage-hint"/);
  assert.deepEqual(
    [
      ...markup.matchAll(/<option value="([a-z_]+)"[^>]*>([^<]+)<\/option>/g),
    ].map((m) => [m[1], m[2]]),
    [
      ['all', 'All · 4'],
      ['signed_up', 'Signed up, page not live yet · 1'],
      ['page_live', 'Page live, no tip yet · 0'],
      ['first_tip', 'First tip, not qualified yet · 2'],
      ['qualified', 'Qualified · 1'],
    ],
  );
  assert.match(markup, /<option value="all" selected="">/);
});

test('a pick shows as chosen, and choosing another passes it on', () => {
  const markup = renderToStaticMarkup(
    createElement(StageSelect, props({ pick: 'first_tip' })),
  );
  assert.match(markup, /<option value="first_tip" selected="">/);
  const picked = [];
  const tree = StageSelect(
    props({ pick: 'first_tip', onPick: (v) => picked.push(v) }),
  );
  const select = [...walk(tree)].find((e) => e.type === 'select');
  select.props.onChange({ target: { value: 'qualified' } });
  assert.deepEqual(picked, ['qualified']);
});

test('the line says all of them, or how many of all at the picked stage; read out when it changes', () => {
  const all = renderToStaticMarkup(createElement(StageNote, props()));
  assert.match(
    all,
    /<p role="status" class="tm-hint ops-referrals-say">All 4 referrals, newest first\.<\/p>/,
  );
  assert.doesNotMatch(all, /No referrals at this stage/);
  const first = text(
    renderToStaticMarkup(
      createElement(StageNote, props({ pick: 'first_tip' })),
    ),
  );
  assert.equal(first, 'Showing 2 of 4 · First tip, not qualified yet.');
});

test('a stage with none says so, and Show all goes back to All with focus on Stage', () => {
  const markup = renderToStaticMarkup(
    createElement(StageNote, props({ pick: 'page_live' })),
  );
  const words = text(markup);
  assert.match(words, /Showing 0 of 4 · Page live, no tip yet\./);
  assert.match(markup, /<h3>No referrals at this stage<\/h3>/);
  assert.match(words, /Pick another stage, or All\./);
  assert.match(markup, /<button[^>]*>Show all<\/button>/);

  const picked = [];
  let focused = 0;
  const tree = StageNote(
    props({
      pick: 'page_live',
      onPick: (v) => picked.push(v),
      selectRef: { current: { focus: () => (focused += 1) } },
    }),
  );
  const showAll = [...walk(tree)].find((e) => e.props.children === 'Show all');
  showAll.props.onClick();
  assert.deepEqual(picked, ['all']);
  assert.equal(focused, 1);
});
