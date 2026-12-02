import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { checkDesign, defaultStudioDocument } from '@tipme/contracts';
import {
  numberFindings,
  showWords,
} from '../src/app/dashboard/studio/check-spots.ts';
import {
  placeBadges,
  sameSpot,
  spotKey,
} from '../src/app/studio-preview/spot-layout.ts';
import {
  PREVIEW_GO,
  PREVIEW_MARKS,
  goMessage,
  isPreviewMessage,
  findSpot,
  marksMessage,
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

/**
 * A stand-in for the preview document: elements with `dataset`, children and whether they are
 * drawn (`getClientRects`), and `querySelectorAll` for the few selectors findSpot uses.
 */
function fakeDom(nodes) {
  const el = ({ data = {}, id, cls = [], drawn = true, children = [] }) => {
    const self = {
      id,
      dataset: data,
      cls,
      children: children.map(el),
      getClientRects: () => (drawn ? [{}] : []),
      querySelectorAll(selector) {
        const all = [];
        const walk = (n) => {
          for (const c of n.children) {
            all.push(c);
            walk(c);
          }
        };
        walk(self);
        return all.filter((c) => matches(c, selector));
      },
    };
    return self;
  };
  const matches = (c, selector) =>
    selector.split(',').some((one) => {
      const s = one.trim();
      if (s === '[data-spot-block]') return 'spotBlock' in c.dataset;
      if (s === '[data-spot-image]') return 'spotImage' in c.dataset;
      if (s.startsWith('#')) return c.id === s.slice(1);
      if (s.startsWith('.')) return c.cls.includes(s.slice(1));
      throw new SyntaxError(`unexpected selector ${s}`);
    });
  return el({ children: nodes });
}

test('each spot is found by comparing ids, never by building a selector from them', () => {
  const quoted = 'a"]b';
  const root = fakeDom([
    // Signboard draws its first section twice; the hidden copy is skipped.
    { data: { spotBlock: 'gal00001' }, drawn: false },
    {
      data: { spotBlock: 'gal00001' },
      children: [{ data: { spotImage: A } }, { data: { spotImage: B } }],
    },
    { data: { spotBlock: quoted } },
    { id: 'studio-name' },
    { cls: ['studio-cover'] },
  ]);
  const photo = findSpot(root, { n: 1, block: 'gal00001', image: B });
  assert.equal(photo.found, 'spot');
  assert.equal(photo.el.dataset.spotImage, B);
  assert.equal(
    findSpot(root, { n: 2, block: 'gal00001' }).el.children.length,
    2,
  );
  // An id with a quote is only ever compared, so nothing throws.
  assert.equal(
    findSpot(root, { n: 3, block: quoted }).el.dataset.spotBlock,
    quoted,
  );
  assert.equal(findSpot(root, { n: 4, area: 'name' }).el.id, 'studio-name');
  assert.deepEqual(findSpot(root, { n: 5, area: 'cover' }).el.cls, [
    'studio-cover',
  ]);
  assert.equal(findSpot(root, { n: 6, block: 'nothere1' }), null);
});

test('a malformed marks or go message is refused, whatever its spots hold', () => {
  const ok = { n: 1, block: 'gal00001', image: B };
  assert.ok(isPreviewMessage(marksMessage([ok, { n: 2, area: 'cover' }], 1)));
  for (const spots of [
    [null],
    ['x'],
    [{ n: '1', block: 'gal00001' }],
    [{ n: 0, block: 'gal00001' }],
    [{ n: 1.5, block: 'gal00001' }],
    [{ n: 1, block: 5 }],
    [{ n: 1, block: 'gal00001', image: 7 }],
    [{ n: 1, area: 'footer' }],
    [{ n: 1 }],
    [{ n: 1, image: B }],
  ])
    assert.equal(
      isPreviewMessage({ type: PREVIEW_MARKS, spots, scale: 1 }),
      false,
      JSON.stringify(spots),
    );
  for (const scale of [0, -1, Number.NaN, Infinity, '1'])
    assert.equal(
      isPreviewMessage({ type: PREVIEW_MARKS, spots: [ok], scale }),
      false,
      String(scale),
    );
  for (const spot of [null, { n: 1, block: 1 }, { n: 1 }, 'gal00001'])
    assert.equal(
      isPreviewMessage({ type: PREVIEW_GO, spot }),
      false,
      JSON.stringify(spot),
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

// Fix pass 1 (final review of PR #362).

// I-2: a gallery block and its first photo can share a top left corner (Clear's strip starts at
// the block's edge): each mark's numbers stay readable.
test('badges of marks that share a corner never cover each other', () => {
  const page = { k: 1, pageLeft: 0, pageTop: 0, pageRight: 390 };
  const marks = [
    { key: 'block', ns: [1], left: 20, top: 400, width: 350, height: 200 },
    { key: 'photo', ns: [2], left: 20, top: 400, width: 150, height: 200 },
    // A third on the same corner, with two numbers.
    { key: 'other', ns: [3, 4], left: 20, top: 400, width: 100, height: 50 },
  ];
  const placed = placeBadges(marks, page);
  const rects = placed.map((b, i) => ({
    left: marks[i].left + b.badgeX,
    top: marks[i].top + b.badgeY,
    right: marks[i].left + b.badgeX + b.width,
    bottom: marks[i].top + b.badgeY + b.height,
  }));
  for (let i = 0; i < rects.length; i += 1)
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      const apart =
        a.right <= b.left ||
        b.right <= a.left ||
        a.bottom <= b.top ||
        b.bottom <= a.top;
      assert.ok(
        apart,
        `badges ${i} and ${j} overlap: ${JSON.stringify([a, b])}`,
      );
    }
  // The first keeps its place over the corner; all stay on the page.
  assert.deepEqual([placed[0].badgeX, placed[0].badgeY], [-12, -12]);
  for (const r of rects) {
    assert.ok(r.left >= 0 && r.right <= 390, JSON.stringify(r));
    assert.ok(r.top >= 0);
  }
});

test('badges at the page edge are kept on the page', () => {
  const [b] = placeBadges(
    [{ key: 'cover', ns: [1], left: 5, top: 5, width: 380, height: 200 }],
    { k: 2, pageLeft: 0, pageTop: 0, pageRight: 390 },
  );
  assert.ok(5 + b.badgeX >= 0 && 5 + b.badgeY >= 0);
  assert.equal(b.height, 48, '24 px on screen at half scale');
});

// I-3: the spot "Show me" asked for is known by what it is, not by its number, which changes as
// findings are fixed.
test('a spot is the same spot whatever its number', () => {
  assert.ok(sameSpot({ n: 2, block: 'emp00002' }, { n: 1, block: 'emp00002' }));
  assert.ok(
    !sameSpot({ n: 2, block: 'emp00002' }, { n: 2, block: 'emp00001' }),
  );
  assert.ok(
    !sameSpot(
      { n: 1, block: 'gal00001' },
      { n: 1, block: 'gal00001', image: B },
    ),
  );
  assert.ok(sameSpot({ n: 4, area: 'name' }, { n: 9, area: 'name' }));
  assert.notEqual(
    spotKey({ n: 1, block: 'gal00001' }),
    spotKey({ n: 1, area: 'cover' }),
  );
});

// M-2 and M-5: what the panel says after "Show me".
test('"Show me" says what it did, and says so when the spot isn’t drawn yet', () => {
  assert.equal(showWords(1, 'spot'), 'Spot 1 shown on the preview.');
  // A photo the preview doesn't draw yet: its block is shown instead.
  assert.equal(showWords(2, 'block'), 'Spot 2 shown on the preview.');
  assert.equal(
    showWords(3, 'none'),
    'Spot 3 isn’t on your page yet, so the preview can’t show it.',
  );
});

test('the panel announces what "Show me" did, and shows the not-yet line', async () => {
  const { CheckPanel } = await loadCheckPanel();
  const doc = draft({ style: 'journal' });
  const props = (shown) => ({
    id: 'chk',
    check: checkDesign(doc, ctx),
    draft: doc,
    images: [],
    onFix() {},
    onInput() {},
    onShow() {},
    readOnly: false,
    shown,
  });
  const done = renderToStaticMarkup(
    createElement(CheckPanel, props({ n: 1, found: 'spot', round: 1 })),
  );
  assert.match(
    done,
    /<p class="sr-only" role="status">Spot 1 shown on the preview\.<\/p>/,
  );
  const notYet = renderToStaticMarkup(
    createElement(CheckPanel, props({ n: 2, found: 'none', round: 2 })),
  );
  assert.match(
    notYet,
    /<p class="pst-note pst-spot-status" role="status">Spot 2 isn’t on your page yet, so the preview can’t show it\.<\/p>/,
  );
});
