import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { checkDesign, defaultStudioDocument } from '@tipme/contracts';
import { numberFindings } from '../src/app/dashboard/studio/check-spots.ts';
import {
  PREVIEW_GO,
  PREVIEW_MARKS,
  goMessage,
  isPreviewMessage,
  marksMessage,
  spotSelector,
} from '../src/app/studio-preview/preview-message.ts';

// The design check shows each finding's spot (design 2026-12-01-studio-check-spots): a number and,
// for a photo, a thumbnail of that exact photo in the card, and a matching marker in the preview.

const A = '0000000a-0000-4000-8000-000000000000';
const B = '0000000b-0000-4000-8000-000000000000';
const C = '0000000c-0000-4000-8000-000000000000';
const ctx = {
  images: {
    [A]: { width: 2400, height: 2400, bytes: 300_000 },
    // Too small for a gallery tile in every style here (Journal 197, Stage 156 at 1440).
    [B]: { width: 150, height: 150, bytes: 20_000 },
    [C]: { width: 2400, height: 2400, bytes: 300_000 },
  },
  videos: {},
  profile: { name: 'Ɗanlami Bello', bio: true, links: 0 },
  plan: 'pro',
  coverKind: 'design',
  hasAvatar: true,
};
const draft = (extra = {}) => ({
  ...defaultStudioDocument(),
  blocks: [
    {
      id: 'gal00001',
      kind: 'gallery',
      images: [
        { imageId: A, alt: 'One' },
        { imageId: B, alt: 'Two' },
        { imageId: C, alt: 'Three' },
      ],
    },
    { id: 'empty001', kind: 'text', variant: 'paragraph', text: '' },
  ],
  ...extra,
});

test('findings with a spot are numbered in the order the panel lists them: issues, then notices', () => {
  const doc = draft({ style: 'journal' });
  const check = checkDesign(doc, ctx);
  assert.deepEqual(
    check.issues.map((i) => i.rule),
    ['photo-resolution', 'empty-block'],
  );
  assert.deepEqual(
    check.notices.map((n) => n.rule),
    ['name-fallback', 'missing-links'],
  );
  const shown = numberFindings(check, doc);
  assert.deepEqual(shown.issues, [
    { n: 1, spot: { n: 1, block: 'gal00001', image: B }, thumb: B },
    { n: 2, spot: { n: 2, block: 'empty001' } },
  ]);
  assert.deepEqual(shown.notices, [
    { n: 3, spot: { n: 3, area: 'name' } },
    null,
  ]);
  assert.deepEqual(
    shown.spots.map((s) => s.n),
    [1, 2, 3],
  );
});

test('the thumbnail is the exact photo: the gallery photo the issue names, a photo block its own', () => {
  const doc = draft({
    style: 'stage',
    blocks: [
      {
        id: 'gal00001',
        kind: 'gallery',
        images: [
          { imageId: A, alt: '' },
          { imageId: C, alt: 'Three' },
        ],
      },
      { id: 'photo001', kind: 'photo', imageId: B, alt: 'A photo' },
    ],
  });
  const check = checkDesign(doc, { ...ctx, plan: 'free' });
  const shown = numberFindings(check, doc);
  const byRule = Object.fromEntries(
    check.issues.map((i, k) => [
      `${i.rule}:${i.at.block ?? i.at.row}`,
      shown.issues[k],
    ]),
  );
  // A Pro style is about the whole page: no spot, no number.
  assert.equal(byRule['pro-only:style'], null);
  assert.equal(
    byRule['pro-only:gal00001'].thumb,
    A,
    'a gallery: its first photo',
  );
  assert.equal(byRule['photo-alt:gal00001'].thumb, A, 'the undescribed photo');
  assert.equal(byRule['pro-only:photo001'].thumb, B);
  assert.equal(byRule['photo-resolution:photo001'].thumb, B);
  // Stage's cover nudge points at the cover.
  assert.deepEqual(
    shown.notices.find((n) => n?.spot.area === 'cover')?.spot.area,
    'cover',
  );
});

test('a finding about a block the draft no longer has gets no spot', () => {
  const doc = draft();
  const check = checkDesign(doc, ctx);
  const without = { ...doc, blocks: doc.blocks.slice(0, 1) };
  const shown = numberFindings(check, without);
  assert.equal(shown.issues[1], null);
  // The numbers close up: the name notice is 2.
  assert.deepEqual(shown.spots, [
    { n: 1, block: 'gal00001', image: B },
    { n: 2, area: 'name' },
  ]);
});

test('"Show me" sends the preview the target; the markers message carries every spot', () => {
  const spot = { n: 1, block: 'gal00001', image: B };
  const go = goMessage(spot);
  assert.deepEqual(go, { type: PREVIEW_GO, spot });
  assert.ok(isPreviewMessage(go));
  const marks = marksMessage([spot, { n: 2, area: 'name' }], 0.8);
  assert.equal(marks.type, PREVIEW_MARKS);
  assert.equal(marks.scale, 0.8);
  assert.equal(marks.spots.length, 2);
  assert.ok(isPreviewMessage(marks));
  assert.ok(!isPreviewMessage({ type: PREVIEW_GO }), 'a go names its spot');
  assert.ok(!isPreviewMessage({ type: PREVIEW_MARKS, spots: 'x' }));
});

test('each spot has a selector in the preview document', () => {
  assert.equal(
    spotSelector({ n: 1, block: 'gal00001', image: B }),
    `[data-spot-block="gal00001"] [data-spot-image="${B}"]`,
  );
  assert.equal(
    spotSelector({ n: 2, block: 'empty001' }),
    '[data-spot-block="empty001"]',
  );
  // A style's name, or Classic's (today's identity block).
  assert.equal(
    spotSelector({ n: 3, area: 'name' }),
    '#studio-name, #profile-name',
  );
  assert.equal(
    spotSelector({ n: 4, area: 'cover' }),
    '.studio-hero, .studio-cover',
  );
});

// The check panel is TSX with `@/` imports: transpiled into a cache folder, its imports pointed at
// stand-ins (as studio-editor.test.mjs does for the style cards).
async function loadCheckPanel() {
  const studio = new URL('../src/app/dashboard/studio/', import.meta.url);
  const out = new URL(
    '../node_modules/.cache/check-panel-test/',
    import.meta.url,
  );
  mkdirSync(out, { recursive: true });
  const point = {
    'next/link': './stub-link.mjs',
    '@tipme/ui': './stub-ui.mjs',
    './block-forms': './stub-forms.mjs',
    './check-spots': new URL('check-spots.ts', studio).href,
    './studio-editor-model': new URL('studio-editor-model.ts', studio).href,
  };
  writeFileSync(
    new URL('stub-link.mjs', out),
    `import { createElement } from 'react';
export default (p) => createElement('a', p);`,
  );
  writeFileSync(
    new URL('stub-ui.mjs', out),
    `import { createElement } from 'react';
export const Button = ({ variant, ...p }) => createElement('button', { ...p, 'data-variant': variant });`,
  );
  writeFileSync(
    new URL('stub-forms.mjs', out),
    `import { createElement } from 'react';
export const Thumb = (p) => createElement('img', { className: 'pst-thumb', 'data-image': p.imageId, alt: '' });`,
  );
  let js = ts.transpileModule(
    readFileSync(new URL('check-panel.tsx', studio), 'utf8'),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  for (const [spec, to] of Object.entries(point))
    js = js
      .replaceAll(`'${spec}'`, `'${to}'`)
      .replaceAll(`"${spec}"`, `"${to}"`);
  writeFileSync(new URL('check-panel.mjs', out), js);
  return import(new URL('check-panel.mjs', out).href);
}

test('the card shows the number, the exact photo and "Show me"; a page-wide finding shows none', async () => {
  const { CheckPanel } = await loadCheckPanel();
  const doc = draft({ style: 'journal' });
  const check = checkDesign(doc, ctx);
  const html = renderToStaticMarkup(
    createElement(CheckPanel, {
      id: 'chk',
      check,
      draft: doc,
      images: [],
      onFix() {},
      onInput() {},
      onShow() {},
      readOnly: false,
    }),
  );
  const cards = html.split('<li class="pst-issue"').slice(1);
  assert.equal(cards.length, 2);
  assert.match(cards[0], /class="pst-spot-n"[^>]*>1</);
  assert.match(
    cards[0],
    new RegExp(`data-image="${B}"`),
    'photo 2, the small one',
  );
  assert.match(cards[0], />Show me</);
  assert.match(cards[1], /class="pst-spot-n"[^>]*>2</);
  assert.doesNotMatch(
    cards[1],
    /pst-thumb/,
    'an empty text block has no photo',
  );
  // The name notice is number 3; the links notice has no spot.
  assert.match(html, /class="pst-spot-n"[^>]*>3</);
  const notices = html
    .slice(html.indexOf('<ul class="pst-fixed">'))
    .split('<li')
    .slice(1);
  assert.match(notices[0], /Your name has a letter/);
  assert.match(notices[0], />Show me</);
  assert.match(notices[1], /Add links in Settings/);
  assert.doesNotMatch(notices[1], /Show me|pst-spot-n/);
  // Every spot's "Show me" names it for a screen reader.
  assert.match(html, /aria-label="Show me spot 1 on the preview"/);
});

test('with no finding to point at, the panel draws no numbers', async () => {
  const { CheckPanel } = await loadCheckPanel();
  const doc = { ...defaultStudioDocument(), blocks: [] };
  const html = renderToStaticMarkup(
    createElement(CheckPanel, {
      id: 'chk',
      check: checkDesign(doc, {
        ...ctx,
        profile: { name: 'Kemi Adeyinka', bio: true, links: 0 },
      }),
      draft: doc,
      images: [],
      onFix() {},
      onInput() {},
      onShow() {},
      readOnly: false,
    }),
  );
  assert.doesNotMatch(html, /pst-spot-n|Show me/);
});
