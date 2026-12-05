import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_IDS,
  TEMPLATE_COPY,
  accentValues,
  checkDesign,
  studioDocumentSchema,
} from '@tipme/contracts';
import {
  accentChoices,
  accentHeading,
  accentNote,
  coverChoices,
  proBanner,
  selectedAccent,
  styleCardLabel,
  styleHeading,
  styleSummary,
  withAccent,
  withCover,
  withMode,
  withStyle,
} from '../src/app/dashboard/studio/style-tab-model.ts';
import {
  checkBadge,
  checkShown,
  fixesInput,
  fixesLinks,
  fixesNow,
  issueTab,
  passingWords,
  blockedIntro,
  hasChangesToDiscard,
  lapseBanner,
  previewsPro,
  PREVIEWING,
  publishFailureWords,
  publishLabel,
  publishOutcome,
  publishTally,
  RELOAD_FAILED,
  SAVE_WORDS,
  saveWords,
  staleBannerWords,
  studioEntry,
  withHeldTemplate,
  withRefusal,
} from '../src/app/dashboard/studio/studio-editor-model.ts';

// Page Studio editor on v2 (styles plan Task 12, PR 4a): the Style tab's pure parts (§10) and
// the editor's (status line, the Check tab's badge, the check's fixes).

const doc = (extra = {}) => ({
  v: 2,
  style: 'clear',
  accent: null,
  mode: 'light',
  cover: 'yours',
  blocks: [
    { id: 'blk00001', kind: 'text', variant: 'heading', text: 'New single' },
    { id: 'blk00002', kind: 'quote', text: 'Sang like home.' },
  ],
  ...extra,
});
const ctx = (extra = {}) => ({
  images: {},
  videos: {},
  profile: { name: 'Kemi Adeyinka', bio: true, links: 3 },
  plan: 'pro',
  coverKind: 'photo',
  hasAvatar: true,
  ...extra,
});
const valid = (d) => studioDocumentSchema.safeParse(d).success;

test('switching style keeps an explicit accent, the mode and the blocks', () => {
  const start = doc({ accent: 'rose', mode: 'dark', cover: 'plain' });
  const next = withStyle(start, 'journal');
  assert.equal(next.style, 'journal');
  assert.equal(next.accent, 'rose');
  assert.equal(next.mode, 'dark');
  assert.equal(next.cover, 'plain', 'Journal offers Plain, so it stays');
  assert.deepEqual(next.blocks, start.blocks);
  assert.ok(valid(next));
  // An accent left at the style's own stays the style's own: each style opens differently.
  assert.equal(withStyle(doc(), 'stage').accent, null);
});

test('switching to a style without the current cover type selects Your cover', () => {
  for (const style of ['signboard', 'sprint']) {
    const next = withStyle(doc({ cover: 'gradient' }), style);
    assert.equal(next.cover, 'yours', style);
    assert.ok(valid(next), style);
  }
  // And a cover the new style offers is kept.
  assert.equal(
    withStyle(doc({ cover: 'gradient' }), 'linen').cover,
    'gradient',
  );
  assert.equal(withStyle(doc({ cover: 'plain' }), 'sprint').cover, 'plain');
});

test('browsing styles keeps the last cover choice: Clear+Gradient → Sprint → Journal restores Gradient', () => {
  // The person chose Gradient on Clear; arrows then pass Sprint (no gradient) on the way to Journal.
  const wanted = 'gradient';
  const clear = doc({ cover: 'gradient' });
  const sprint = withStyle(clear, 'sprint', wanted);
  assert.equal(sprint.cover, 'yours', 'Sprint has no gradient: Your cover');
  assert.ok(valid(sprint));
  const journal = withStyle(sprint, 'journal', wanted);
  assert.equal(journal.cover, 'gradient', 'Journal offers it again: restored');
  assert.ok(valid(journal));
  // Without a remembered choice, the document's own cover is used as before.
  assert.equal(withStyle(sprint, 'journal').cover, 'yours');
});

test('choosing TipMe purple stores no accent', () => {
  const classic = doc({ style: 'classic', accent: 'green' });
  const purple = accentChoices('classic', 'pro')[0];
  assert.equal(purple.name, 'TipMe purple');
  assert.equal(purple.value, null);
  const next = withAccent(classic, purple.value);
  assert.equal(next.accent, null);
  assert.equal(selectedAccent(next), null);
  assert.equal(accentHeading(next), 'TipMe purple');
  // Classic back at every default is exactly a page that never opened the Studio (§9.1).
  assert.deepEqual(
    withAccent(
      { ...classic, blocks: [], mode: 'light', cover: 'yours' },
      purple.value,
    ),
    {
      v: 2,
      style: 'classic',
      accent: null,
      mode: 'light',
      cover: 'yours',
      blocks: [],
    },
  );
});

test('the accent swatches: TipMe purple first on Classic, the eight, then From your photo', () => {
  const names = (style) => accentChoices(style, 'pro').map((a) => a.name);
  const eight = [
    'Ink',
    'Blue',
    'Lagoon',
    'Green',
    'Violet',
    'Rose',
    'Coral',
    'Amber',
  ];
  assert.deepEqual(names('classic'), [
    'TipMe purple',
    ...eight,
    'From your photo',
  ]);
  assert.deepEqual(names('clear'), [...eight, 'From your photo']);
  // A style's own accent shows selected while nothing is picked (Clear's is Blue).
  assert.equal(selectedAccent(doc()), 'blue');
  assert.equal(accentHeading(doc()), 'Blue');
  assert.equal(accentHeading(doc({ accent: 'photo' })), 'From your photo');
  assert.equal(withAccent(doc(), 'amber').accent, 'amber');
});

// Addendum §5.1: a null default is TipMe purple, so it leads the swatches wherever it is the
// style's own, not only on Classic.
test('TipMe purple leads the swatches on every style whose default is no accent', () => {
  assert.deepEqual(accentChoices('creator', 'pro')[0], {
    value: null,
    name: 'TipMe purple',
    fill: '#7a32f9',
    disabled: false,
  });
  assert.equal(accentChoices('creator', 'pro').length, 10);
  assert.equal(accentChoices('professional', 'pro')[0].value, 'ink');
  assert.equal(accentChoices('professional', 'pro').length, 9);
  assert.equal(accentChoices('classic', 'pro')[0].name, 'TipMe purple');
  assert.equal(accentChoices('classic', 'pro').length, 10);
  assert.equal(
    accentHeading(doc({ style: 'creator', accent: null })),
    'TipMe purple',
  );
});

test('card labels: "Clear, Quiet, bright, precise. Free." and Classic adds "The default."', () => {
  assert.equal(styleCardLabel('clear'), 'Clear, Quiet, bright, precise. Free.');
  assert.equal(
    styleCardLabel('stage'),
    'Stage, House lights down, spotlight up. Pro.',
  );
  assert.equal(
    styleCardLabel('classic'),
    'Classic, Today’s TipMe page, unchanged. Free. The default.',
  );
  for (const id of STUDIO_STYLE_IDS)
    assert.match(styleCardLabel(id), /^[A-Z][a-z]+, .+\. (Free|Pro)\./, id);
});

// The style cards are TSX with an `@/` import, so they and the radio group are transpiled into a
// cache folder inside the app, their imports pointed at the real modules (as
// studio-style-page.test.mjs does for the renderer).
async function loadStyleCards() {
  const studio = new URL('../src/app/dashboard/studio/', import.meta.url);
  const out = new URL(
    '../node_modules/.cache/studio-cards-test/',
    import.meta.url,
  );
  mkdirSync(out, { recursive: true });
  const point = {
    '@/components/studio-styles/style-fonts': new URL(
      '../src/components/studio-styles/style-fonts.ts',
      import.meta.url,
    ).href,
    './style-tab-model': new URL('style-tab-model.ts', studio).href,
    './template-model': new URL('template-model.ts', studio).href,
    './segmented': './segmented.mjs',
    './style-cards': './style-cards.mjs',
  };
  for (const [name, from] of [
    ['segmented.mjs', 'segmented.tsx'],
    ['style-cards.mjs', 'style-cards.tsx'],
    ['template-cards.mjs', 'template-cards.tsx'],
  ]) {
    let js = ts.transpileModule(readFileSync(new URL(from, studio), 'utf8'), {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    for (const [spec, to] of Object.entries(point))
      js = js
        .replaceAll(`'${spec}'`, `'${to}'`)
        .replaceAll(`"${spec}"`, `"${to}"`);
    // The cards' sheet is the bundler's to load, not Node's.
    js = js.replace(/^import ['"]\.\/cards\.css['"];$/m, '');
    writeFileSync(new URL(name, out), js);
  }
  return {
    ...(await import(new URL('style-cards.mjs', out).href)),
    ...(await import(new URL('template-cards.mjs', out).href)),
  };
}

/** Each card's miniature as the sequence of its parts' classes (its drawing, minus the colours). */
function miniatures(html) {
  const found = {};
  const starts = [
    ...html.matchAll(/<span class="pst-mini" data-mini="([a-z]+)"/g),
  ];
  for (const [i, match] of starts.entries()) {
    const end = html.indexOf('<span class="pst-card__', match.index);
    const body = html.slice(
      match.index,
      end < 0 ? (starts[i + 1]?.index ?? html.length) : end,
    );
    found[match[1]] = {
      body,
      parts: [...body.matchAll(/class="([^"]+)"/g)].map((m) => m[1]).join(' '),
    };
  }
  return found;
}

test('every style card draws its own miniature', async () => {
  const { StyleCards } = await loadStyleCards();
  for (const plan of ['free', 'pro']) {
    const html = renderToStaticMarkup(
      createElement(StyleCards, {
        doc: doc({ style: 'creator', accent: null }),
        plan,
        name: 'Kemi Adeyinka',
        photoAccent: null,
        labelledBy: 'style-heading',
        onChange() {},
        readOnly: false,
      }),
    );
    const minis = miniatures(html);
    // One miniature per card, in registry order, each its own.
    assert.deepEqual(Object.keys(minis), [...STUDIO_STYLE_IDS]);
    for (const id of STUDIO_STYLE_IDS)
      assert.equal(
        html.split(`data-mini="${id}"`).length - 1,
        1,
        `one ${id} miniature`,
      );
    for (const [i, a] of STUDIO_STYLE_IDS.entries())
      for (const b of STUDIO_STYLE_IDS.slice(i + 1))
        assert.notEqual(
          minis[a].parts,
          minis[b].parts,
          `${a} and ${b} draw different miniatures (no fallback drawing)`,
        );
    // A miniature is a picture: hidden from screen readers, the card's visible name says what it is.
    for (const id of STUDIO_STYLE_IDS) {
      assert.match(
        minis[id].body,
        /^<span class="pst-mini"[^>]*aria-hidden="true"/,
        id,
      );
      assert.match(
        html,
        new RegExp(`<span class="pst-card__name">${STUDIO_STYLES[id].name}`),
        id,
      );
    }
    // Creator: a photo band, the avatar overlapping it, icon dots, a deep two-line Tip, rows.
    const creator = minis.creator.parts;
    for (const part of [
      'pst-mini__cover',
      'pst-mini__avatar',
      'pst-mini__name',
      'pst-mini__icons',
      'pst-mini__deep',
      'pst-mini__row',
    ])
      assert.ok(creator.includes(part), `Creator draws ${part}`);
    assert.equal(
      (minis.creator.body.match(/pst-mini__line/g) ?? []).length,
      2,
      'Creator’s Tip has two lines',
    );
    assert.match(minis.creator.body, /--m-deep:#[0-9a-f]{6}/i);
    // Professional: a photo band, a rising card with the identity, icons, rows and a dark pill.
    const pro = minis.professional.parts;
    for (const part of [
      'pst-mini__cover',
      'pst-mini__rise',
      'pst-mini__avatar',
      'pst-mini__name',
      'pst-mini__icons',
      'pst-mini__row',
      'pst-mini__pill',
    ])
      assert.ok(pro.includes(part), `Professional draws ${part}`);
    assert.ok(
      pro.indexOf('pst-mini__pill') > pro.indexOf('pst-mini__rise'),
      'the pill sits on the card',
    );
  }
});

test('every template card has a name, a description and a miniature in its accent and mode', async () => {
  const { TemplateCards } = await loadStyleCards();
  for (const plan of ['free', 'pro']) {
    const html = renderToStaticMarkup(
      createElement(TemplateCards, {
        doc: doc({ style: 'classic', accent: null }),
        plan,
        name: 'Kemi Adeyinka',
        photoAccent: null,
        labelledBy: 'templates-heading',
        value: null,
        onChange() {},
      }),
    );
    // One radio group of native radios: "No template" first (checked here), then the six.
    assert.match(
      html,
      /^<div role="radiogroup" aria-labelledby="templates-heading"/,
    );
    const radios = [...html.matchAll(/<input type="radio"[^>]*>/g)].map(
      (m) => m[0],
    );
    assert.equal(radios.length, 1 + STUDIO_TEMPLATE_IDS.length);
    assert.match(radios[0], /checked=""/);
    assert.match(html, /class="pst-tcard__name">No template</);
    const cards = html.split('<label class="pst-tcard"').slice(2);
    assert.equal(cards.length, STUDIO_TEMPLATE_IDS.length);
    for (const [i, id] of STUDIO_TEMPLATE_IDS.entries()) {
      const card = cards[i];
      const t = STUDIO_TEMPLATES[id];
      const name = TEMPLATE_COPY.name[id];
      const line = TEMPLATE_COPY.describe[id];
      assert.ok(name.length > 0 && name.length <= 22, `${id} name`);
      assert.ok(line.length > 0 && line.length <= 48, `${id} description`);
      assert.match(card, new RegExp(`class="pst-tcard__name">${name}<`), id);
      assert.match(card, new RegExp(`class="pst-tcard__line">${line}<`), id);
      // The radio's name is the visible name; its description the visible line (P-16).
      const nameId = /<span id="([^"]+)" class="pst-tcard__name"/.exec(card)[1];
      const lineId = /<span id="([^"]+)" class="pst-tcard__line"/.exec(card)[1];
      assert.match(card, new RegExp(`aria-labelledby="${nameId}"`), id);
      assert.match(card, new RegExp(`aria-describedby="${lineId}"`), id);
      // The miniature: the template's style, in its mode, drawn in its accent for that mode.
      const mode =
        t.mode === 'auto' ? STUDIO_STYLES[t.style].naturalMode : t.mode;
      const acc = accentValues(t.style, t.accent, mode, null);
      const mini =
        /<span class="pst-mini" data-mini="([a-z]+)" data-mode="([a-z]+)" style="([^"]*)" aria-hidden="true"/.exec(
          card,
        );
      assert.ok(mini, `${id} draws a miniature`);
      assert.equal(mini[1], t.style, id);
      assert.equal(mini[2], mode, id);
      assert.match(mini[3], new RegExp(`--m-acc:${acc.fill}`, 'i'), id);
      assert.match(mini[3], new RegExp(`--m-acc-label:${acc.label}`, 'i'), id);
      // Free sees each one marked PRO (a preview); Pro doesn't.
      assert.equal(card.includes('>PRO<'), plan === 'free', `${id} on ${plan}`);
    }
  }
  // A template hidden on another style checks nothing; the shown one is checked.
  const shown = renderToStaticMarkup(
    createElement(TemplateCards, {
      doc: doc({ style: 'creator', template: 'musician' }),
      plan: 'pro',
      name: 'Kemi',
      photoAccent: null,
      labelledBy: 'h',
      value: 'musician',
      onChange() {},
    }),
  );
  const checked = [...shown.matchAll(/<input type="radio"[^>]*>/g)].filter(
    (m) => m[0].includes('checked'),
  );
  assert.equal(checked.length, 1);
  assert.match(checked[0][0], /value="musician"/);
  const hidden = renderToStaticMarkup(
    createElement(TemplateCards, {
      doc: doc({ style: 'clear', template: 'musician' }),
      plan: 'pro',
      name: 'Kemi',
      photoAccent: null,
      labelledBy: 'h',
      value: undefined,
      onChange() {},
    }),
  );
  assert.doesNotMatch(hidden, /checked=""/);
});

test('on Free, template fields no held version holds are a preview while the page shows them, and go back silently once it doesn\u2019t (ruling P-3)', () => {
  const held = (draft, published = null) => ({ draft, published });
  const personal = doc({
    style: 'creator',
    accent: 'green',
    template: 'personal',
    tipLabel: null,
  });
  // A lapsed Creator draft that holds Personal: its own edits save; swapping to Musician (also
  // Creator) is a preview, nothing saved.
  assert.equal(previewsPro(personal, held(personal), 'free'), false);
  const musician = {
    ...personal,
    accent: 'rose',
    mode: 'dark',
    template: 'musician',
    tipLabel: null,
  };
  assert.equal(previewsPro(musician, held(personal), 'free'), true);
  // New Tip wording on the held template is a preview too; going back to the default is not.
  assert.equal(
    previewsPro(
      { ...personal, tipLabel: 'say-thank-you' },
      held(personal),
      'free',
    ),
    true,
  );
  // Pro saves anything.
  assert.equal(previewsPro(musician, held(personal), 'pro'), false);
  // A Free person previews Musician on Clear, then picks Clear: not a preview (Clear doesn't show
  // Musician), and what a save keeps has no template fields, so the save is accepted.
  const onClear = { ...doc(), template: 'musician', tipLabel: null };
  assert.equal(previewsPro(onClear, held(doc()), 'free'), false);
  const kept = withHeldTemplate(onClear, held(doc()), 'free');
  assert.deepEqual(kept, doc());
  assert.equal(valid(kept), true);
  // Held fields stay; nothing to take back gives the same object; Pro keeps everything.
  const keptHeld = { ...doc(), template: 'personal', tipLabel: null };
  assert.equal(withHeldTemplate(keptHeld, held(personal), 'free'), keptHeld);
  assert.equal(withHeldTemplate(onClear, held(doc()), 'pro'), onClear);
});

test('the heading reads "4 of 11 free" on Free and "11 styles" on Pro', () => {
  assert.equal(styleHeading('free'), '4 of 11 free');
  assert.equal(styleHeading('pro'), '11 styles');
  assert.equal(
    proBanner(),
    'Stage, Signboard, Sprint, Tiles, Horizon, Creator and Professional come with Pro.',
  );
});

test('on Free, a Pro style neither the stored draft nor the published version holds is a preview (§12.4)', () => {
  const held = (draft, published = null) => ({ draft, published });
  // Free on Clear picks Stage: a preview, never saved (the server would refuse the switch).
  assert.equal(previewsPro(doc({ style: 'stage' }), held(doc()), 'free'), true);
  // A free style is never a preview; Pro saves anything.
  assert.equal(
    previewsPro(doc({ style: 'journal' }), held(doc()), 'free'),
    false,
  );
  assert.equal(previewsPro(doc({ style: 'stage' }), held(doc()), 'pro'), false);
  // A lapsed draft that holds Stage, or a published Stage, saves it (§11: a held Pro item saves).
  const stage = doc({ style: 'stage' });
  assert.equal(previewsPro(stage, held(stage), 'free'), false);
  assert.equal(previewsPro(stage, held(doc(), stage), 'free'), false);
  // Edits to a held Stage aren't a preview either; another Pro style is.
  assert.equal(
    previewsPro(doc({ style: 'stage', mode: 'dark' }), held(stage), 'free'),
    false,
  );
  assert.equal(previewsPro(doc({ style: 'tiles' }), held(stage), 'free'), true);
});

test('Free sees the photo swatch disabled with "“From your photo” comes with Pro."', () => {
  const photo = (plan, hasAvatar = true) =>
    accentChoices('clear', plan, hasAvatar).at(-1);
  assert.equal(photo('free').name, 'From your photo');
  assert.equal(photo('free').disabled, true);
  assert.equal(
    accentNote(doc(), { plan: 'free', hasAvatar: true, photoAccent: null }),
    '“From your photo” comes with Pro.',
  );
  // Pro with no profile photo: disabled, with the reason (§6).
  assert.equal(photo('pro', false).disabled, true);
  assert.equal(
    accentNote(doc(), { plan: 'pro', hasAvatar: false, photoAccent: null }),
    'Add a profile photo to use this.',
  );
  // Pro with a photo: chosen, it says where the colour comes from, and why a fallback is used.
  assert.equal(photo('pro').disabled, false);
  assert.equal(
    accentNote(doc({ accent: 'photo' }), {
      plan: 'pro',
      hasAvatar: true,
      photoAccent: null,
    }),
    'Picked from your profile photo and checked for contrast in light and dark.',
  );
  assert.equal(
    accentNote(doc({ accent: 'photo' }), {
      plan: 'pro',
      hasAvatar: true,
      photoAccent: { failed: true, fallback: 'green' },
    }),
    'Picked from your profile photo and checked for contrast in light and dark. Your photo’s colours didn’t pass our contrast check, so your page uses Green.'.replace(
      /’/g,
      "'",
    ),
  );
  assert.equal(
    accentNote(doc(), { plan: 'pro', hasAvatar: true, photoAccent: null }),
    null,
    'nothing to say for a curated accent',
  );
});

test('the Cover control shows Your cover and Plain only for Signboard and Sprint', () => {
  const labels = (style) => coverChoices(style).map((c) => c.label);
  assert.deepEqual(labels('signboard'), ['Your cover', 'Plain']);
  assert.deepEqual(labels('sprint'), ['Your cover', 'Plain']);
  for (const style of ['classic', 'clear', 'stage', 'horizon'])
    assert.deepEqual(labels(style), ['Your cover', 'Gradient', 'Plain']);
  assert.equal(withCover(doc(), 'plain').cover, 'plain');
  assert.equal(withMode(doc(), 'auto').mode, 'auto');
});

test('the summary reads "Clear · Blue · Auto · Your cover · 5 blocks"', () => {
  assert.equal(
    styleSummary(doc({ mode: 'auto' }), 5),
    'Clear · Blue · Auto · Your cover · 5 blocks',
  );
  assert.equal(
    styleSummary(doc({ style: 'classic', cover: 'plain' }), 1),
    'Classic · TipMe purple · Light · Plain · 1 block',
  );
  assert.equal(
    styleSummary(doc({ accent: 'photo', mode: 'dark' }), 0),
    'Clear · From your photo · Dark · Your cover · 0 blocks',
  );
});

test('the shown check is the server’s for the document it checked, the editor’s otherwise', () => {
  const d = doc();
  const local = checkDesign(d, ctx());
  const server = { ...local, weightBytes: 1 };
  assert.equal(
    checkShown(d, local, { doc: JSON.stringify(d), check: server }),
    server,
  );
  assert.equal(
    checkShown(doc({ mode: 'dark' }), local, {
      doc: JSON.stringify(d),
      check: server,
    }),
    local,
  );
  assert.equal(checkShown(d, local, null), local);
});

test('the Check tab’s badge reads "Pass" or "N to fix"', () => {
  assert.equal(checkBadge(0), 'Pass');
  assert.equal(checkBadge(1), '1 to fix');
  assert.equal(checkBadge(3), '3 to fix');
});

test('a Pro style on Free is a page-level issue the Style tab answers; its fixes are placed', () => {
  const check = checkDesign(
    doc({ style: 'stage', accent: 'photo' }),
    ctx({ plan: 'free' }),
  );
  const style = check.issues.find((i) => i.at.row === 'style');
  const accent = check.issues.find((i) => i.at.row === 'accent');
  assert.ok(style && accent);
  assert.equal(issueTab(style), 'style');
  assert.equal(issueTab(accent), 'style');
  assert.deepEqual(
    fixesInput(style).map((f) => f.id),
    ['choose-free-style'],
  );
  assert.deepEqual(
    fixesLinks(style).map((f) => f.id),
    ['see-pro'],
  );
  assert.deepEqual(
    fixesNow(accent).map((f) => f.id),
    ['use-default-accent'],
  );
  assert.equal(issueTab({ at: { row: '', block: 'blk00001' } }), 'blocks');
});

test('every rule has words in the passing list', () => {
  const check = checkDesign(doc(), ctx());
  const words = passingWords(check);
  assert.equal(words.length, check.passing.length);
  assert.ok(words.every((w) => typeof w === 'string' && w.length > 0));
  assert.ok(words.includes('Long words fit'));
});

test('the button reads "Publish · 2 to fix" while issues remain and "Publish" when the check passes', () => {
  assert.equal(publishLabel(2), 'Publish · 2 to fix');
  assert.equal(publishLabel(1), 'Publish · 1 to fix');
  assert.equal(publishLabel(0), 'Publish');
  // The count is the check's: two empty quotes are two issues.
  const check = checkDesign(
    doc({
      blocks: [
        { id: 'blk00001', kind: 'quote', text: '' },
        { id: 'blk00002', kind: 'quote', text: '' },
      ],
    }),
    ctx(),
  );
  assert.equal(publishLabel(check.issues.length), 'Publish · 2 to fix');
});

test('the publish dialog reads "Design check: N of N pass" over the rules that can block', () => {
  const check = checkDesign(doc(), ctx());
  assert.equal(check.issues.length, 0);
  assert.match(publishTally(check), /^Design check: (\d+) of \1 pass$/);
  assert.equal(publishTally(check), 'Design check: 7 of 7 pass');
  const failing = checkDesign(
    doc({ blocks: [{ id: 'blk00001', kind: 'quote', text: '' }] }),
    ctx(),
  );
  assert.equal(publishTally(failing), 'Design check: 6 of 7 pass');
});

test('after a 422 the server’s issues replace the client’s until the next edit', () => {
  const d = doc();
  const local = checkDesign(d, ctx());
  const issue = {
    rule: 'long-word',
    severity: 'error',
    at: { row: '', block: 'blk00001' },
    message: 'A word is too long for a phone',
    fixes: [],
  };
  const refused = { doc: JSON.stringify(d), issues: [issue] };
  const shown = withRefusal(d, local, refused);
  assert.deepEqual(shown.issues, [issue]);
  assert.ok(!shown.passing.includes('long-word'));
  // The next edit: the editor's own check again.
  assert.equal(withRefusal(doc({ mode: 'dark' }), local, refused), local);
  assert.equal(withRefusal(d, local, null), local);
});

test('a publish answer becomes an outcome: published, the server’s issues, or why it failed', () => {
  const issue = {
    rule: 'long-word',
    severity: 'error',
    at: { row: '', block: 'blk00001' },
    message: 'A word is too long for a phone',
    fixes: [],
  };
  assert.equal(
    publishOutcome({ ok: true, status: 200, data: {} }),
    'published',
  );
  assert.deepEqual(
    publishOutcome({
      ok: false,
      status: 422,
      code: 'STUDIO_DESIGN_CHECK_FAILED',
      issues: [issue],
    }),
    { issues: [issue] },
  );
  // A 422 without issues is no refusal to list: it failed.
  for (const issues of [undefined, []])
    assert.deepEqual(
      publishOutcome({
        ok: false,
        status: 422,
        code: 'STUDIO_DESIGN_CHECK_FAILED',
        ...(issues ? { issues } : {}),
      }),
      { failed: 'other' },
    );
  assert.deepEqual(publishOutcome({ ok: false, status: 0, code: 'NETWORK' }), {
    failed: 'network',
  });
  assert.deepEqual(
    publishOutcome({ ok: false, status: 409, code: 'STUDIO_DRAFT_STALE' }),
    { failed: 'stale' },
  );
  assert.deepEqual(
    publishOutcome({ ok: false, status: 404, code: 'NOT_FOUND' }),
    { failed: 'unavailable' },
  );
  assert.deepEqual(
    publishOutcome({ ok: false, status: 500, code: 'INTERNAL_ERROR' }),
    { failed: 'other' },
  );
});

test('a failed publish says why, never claims a network failure didn’t publish, and offers a retry only when Publish works', () => {
  assert.equal(
    publishFailureWords('network', true),
    'We couldn’t confirm it was published. Check your connection, then reload to see.',
  );
  assert.doesNotMatch(publishFailureWords('network', true), /wasn’t published/);
  assert.equal(
    publishFailureWords('stale', false),
    'This draft changed in another tab. Show the latest to keep editing.',
  );
  assert.equal(
    publishFailureWords('unavailable', true),
    'Page Studio isn’t available right now.',
  );
  assert.equal(
    publishFailureWords('other', true),
    'Your page wasn’t published. Try again in a moment.',
  );
  assert.equal(
    publishFailureWords('other', false),
    'Your page wasn’t published.',
  );
  for (const reason of ['network', 'stale', 'unavailable'])
    assert.doesNotMatch(publishFailureWords(reason, false), /try again/i);
});

test('a stale draft says plainly that Show the latest drops this tab’s last changes', () => {
  // "Show the latest" drops them, so the words say so before the press (Task 14 minor a).
  assert.equal(
    publishFailureWords('stale', false, true),
    'This draft changed in another tab. Showing the latest drops your last changes here.',
  );
  assert.equal(
    publishFailureWords('stale', false, false),
    'This draft changed in another tab. Show the latest to keep editing.',
  );
  assert.equal(
    staleBannerWords(true),
    'Your design was saved somewhere else after this page opened, so we stopped saving here to keep that version. Showing the latest drops your last changes here.',
  );
  assert.equal(
    staleBannerWords(false),
    'Your design was saved somewhere else after this page opened, so we stopped saving here to keep that version.',
  );
  assert.equal(
    RELOAD_FAILED,
    'We couldn’t load the latest. Check your connection, then try again.',
  );
});

test('Discard has something to discard unless the draft is the published page, or Classic with no blocks before any publish', () => {
  const classic = {
    v: 2,
    style: 'classic',
    accent: null,
    mode: 'light',
    cover: 'yours',
    blocks: [],
  };
  assert.equal(hasChangesToDiscard(classic, false), false);
  assert.equal(hasChangesToDiscard({ ...classic, mode: 'dark' }, false), true);
  assert.equal(hasChangesToDiscard(doc(), 'same'), false);
  assert.equal(hasChangesToDiscard(doc(), true), true);
});

test('the list’s intro says the draft is saved only when it is', () => {
  assert.equal(
    blockedIntro(2, 'saved'),
    '2 things to fix first. Your draft is saved.',
  );
  assert.equal(
    blockedIntro(1, 'saved'),
    '1 thing to fix first. Your draft is saved.',
  );
  for (const state of ['pending', 'saving', 'failed'])
    assert.equal(blockedIntro(2, state), '2 things to fix first.');
});

test('the status line says where the draft is ("Saved · not published")', () => {
  assert.equal(saveWords('saved', false), 'Saved · not published');
  assert.equal(saveWords('saved', true), 'Saved · not published');
  assert.equal(saveWords('saved', 'same'), 'Published');
  assert.equal(saveWords('pending', false), 'Saving…');
  assert.equal(saveWords('saving', 'same'), 'Saving…');
  assert.equal(saveWords('failed', true), 'Not saved');
});

test('while previewing a Pro style the status line reads "Previewing a Pro style: not saved"', () => {
  assert.equal(PREVIEWING, 'Previewing a Pro style: not saved');
  for (const state of ['saved', 'pending', 'saving', 'failed'])
    for (const published of [false, true, 'same'])
      assert.equal(saveWords(state, published, true), PREVIEWING);
  assert.equal(saveWords('saved', 'same', false), 'Published');
});

// CI 30 Nov 2026 (Linux, 720 px less a 15 px scrollbar): the header bar wrapped to two rows on
// "Saved · not published" and fitted one on "Saving…", so the cards jumped 48 px on every save. The
// bar sizes its name block to the longest of every status line it can show (SAVE_WORDS).
test('SAVE_WORDS lists every status line the header can show, and nothing else', () => {
  const shown = new Set();
  for (const state of ['saved', 'pending', 'saving', 'failed'])
    for (const published of [false, true, 'same'])
      for (const previewing of [false, true])
        shown.add(saveWords(state, published, previewing));
  assert.deepEqual([...SAVE_WORDS].sort(), [...shown].sort());
});

test('the lapse banner names what visitors see', () => {
  const stage = doc({ style: 'stage', accent: 'coral' });
  assert.equal(
    lapseBanner('free', stage),
    'Your Pro has ended. Your page shows Classic until Pro is back. Your design is kept.',
  );
  // A free style with Pro extras: the photo accent, a Pro block.
  const gallery = { id: 'blk00009', kind: 'gallery', images: [] };
  for (const extras of [
    { accent: 'photo' },
    { blocks: [...doc().blocks, gallery] },
  ])
    assert.equal(
      lapseBanner('free', doc({ style: 'journal', ...extras })),
      'Your Pro has ended. Your page shows Journal without Pro extras until Pro is back. Your design is kept.',
    );
  // No banner on Pro (grace counts as Pro), before any publish, or when nothing published is Pro.
  assert.equal(lapseBanner('pro', stage), null);
  assert.equal(lapseBanner('free', null), null);
  assert.equal(lapseBanner('free', doc({ style: 'journal' })), null);
  assert.equal(
    lapseBanner('free', doc({ style: 'classic', blocks: [] })),
    null,
  );
  // A Pro style left at every default still shows Classic (the standard page) to visitors.
  assert.equal(
    lapseBanner('free', doc({ style: 'horizon', blocks: [] })),
    'Your Pro has ended. Your page shows Classic until Pro is back. Your design is kept.',
  );
});

// Pre-flight ruling P-2: template fields stay stored when a page leaves its template's style
// (templates design §7.4), and a free style never shows them, so they are not a Pro extra.
test('the lapse banner ignores template fields a free style does not show', () => {
  const trio = {
    template: 'musician',
    tipLabel: 'support-my-music',
    linkLabels: [
      { link: 'https://open.spotify.com/artist/kemi', label: 'listen-spotify' },
    ],
  };
  for (const style of ['journal', 'classic'])
    assert.equal(lapseBanner('free', doc({ style, ...trio })), null, style);
  // Anything else Pro still names what visitors see.
  assert.equal(
    lapseBanner('free', doc({ style: 'journal', accent: 'photo', ...trio })),
    'Your Pro has ended. Your page shows Journal without Pro extras until Pro is back. Your design is kept.',
  );
  assert.equal(
    lapseBanner('free', doc({ style: 'creator', ...trio })),
    'Your Pro has ended. Your page shows Classic until Pro is back. Your design is kept.',
  );
});

test('the dashboard entry: hidden while the switch is off; every page opens the editor', () => {
  assert.equal(studioEntry({ status: 404 }), null);
  assert.equal(studioEntry({ status: 500 }), null);
  assert.equal(studioEntry({ status: 200, access: 'edit' }), 'edit');
});

test('the editor never writes markup from text, and names no payment provider', () => {
  const dir = new URL('../src/app/dashboard/studio/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => /\.(tsx?|css)$/.test(f))) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, file);
    assert.doesNotMatch(source, /paystack|flutterwave|monnify|bachs/i, file);
    assert.doesNotMatch(source, /@handle\b/, file);
  }
});

test('the renderer the preview uses has no server-only imports', () => {
  const dir = new URL('../src/components/studio-styles/', import.meta.url);
  for (const file of readdirSync(dir).filter(
    (f) => f.endsWith('.tsx') || f.endsWith('.ts'),
  )) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(
      source,
      /from '(server-only|next\/headers|next\/server|node:[a-z]+)'/,
      file,
    );
  }
});
