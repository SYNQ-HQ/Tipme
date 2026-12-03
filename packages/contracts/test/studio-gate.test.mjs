import assert from 'node:assert/strict';
import { test } from 'node:test';
import fc from 'fast-check';
import {
  STUDIO_PRO_BLOCKS,
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  isClassicDefault,
  proItemsOf,
  resolveStudio,
  studioDocumentSchema,
  studioDraftRefusal,
  studioDraftSchema,
  studioKeepHeld,
  studioShown,
  withoutTemplateFields,
} from '../dist/index.js';
import { runs, seed } from './support/pbt.mjs';
import {
  TODAY,
  studioDocumentArb,
  studioDocumentWithTemplateArb,
} from './support/studio-arbitrary.mjs';
import { KEMI } from './fixtures/studio-examples.mjs';

// What a page shows for its plan, and what a Free save may hold (styles spec §11, §12.5; plan
// ruling R4, Review Focus 1 and 4).

const IMG1 = '00000000-0000-4000-8000-000000000001';
const IMG2 = '00000000-0000-4000-8000-000000000002';
const IMG3 = '00000000-0000-4000-8000-000000000003';

const heading = (id, text = 'New single') => ({
  id,
  kind: 'text',
  variant: 'heading',
  text,
});
const paragraph = (id, text = 'Every tip goes into studio time.') => ({
  id,
  kind: 'text',
  variant: 'paragraph',
  text,
});
const quote = (id, text = 'Sang like home.') => ({ id, kind: 'quote', text });
const gallery = (id, ids = [IMG1, IMG2], alt = 'On stage') => ({
  id,
  kind: 'gallery',
  images: ids.map((imageId) => ({ imageId, alt })),
});
const video = (id) => ({
  id,
  kind: 'video',
  url: 'https://youtu.be/dQw4w9WgXcQ',
});
const doc = (extra = {}) => ({
  v: 2,
  style: 'clear',
  accent: null,
  mode: 'light',
  cover: 'yours',
  blocks: [],
  ...extra,
});

test('a Pro page shows its design; Classic defaults show the standard page', () => {
  const stage = doc({
    style: 'stage',
    accent: 'photo',
    mode: 'dark',
    blocks: [heading('blk00001'), gallery('blk00002')],
  });
  assert.deepEqual(studioShown(stage, 'pro'), stage);
  assert.equal(studioShown(doc({ style: 'classic' }), 'pro'), null);
  assert.equal(studioShown(doc({ style: 'classic' }), 'free'), null);
  // Any one choice on Classic is a design.
  for (const choice of [
    { accent: 'blue' },
    { mode: 'dark' },
    { mode: 'auto' },
    { cover: 'plain' },
    { blocks: [heading('blk00001')] },
  ]) {
    const classic = doc({ style: 'classic', ...choice });
    assert.deepEqual(
      studioShown(classic, 'pro'),
      classic,
      JSON.stringify(choice),
    );
    assert.deepEqual(
      studioShown(classic, 'free'),
      classic,
      JSON.stringify(choice),
    );
  }
});

test('a lapsed Pro style shows Classic with their accent, mode, cover and text and quote blocks', () => {
  const blocks = [
    heading('blk00001'),
    gallery('blk00002'),
    quote('blk00003'),
    video('blk00004'),
    paragraph('blk00005'),
  ];
  assert.deepEqual(
    studioShown(
      doc({
        style: 'stage',
        accent: 'coral',
        mode: 'auto',
        cover: 'gradient',
        blocks,
      }),
      'free',
    ),
    doc({
      style: 'classic',
      accent: 'coral',
      mode: 'auto',
      cover: 'gradient',
      blocks: [heading('blk00001'), quote('blk00003'), paragraph('blk00005')],
    }),
  );
  // The photo accent becomes Classic's purple; Signboard's plain cover stays plain.
  assert.deepEqual(
    studioShown(
      doc({
        style: 'signboard',
        accent: 'photo',
        mode: 'dark',
        cover: 'plain',
      }),
      'free',
    ),
    doc({ style: 'classic', accent: null, mode: 'dark', cover: 'plain' }),
  );
  // Nothing left but Classic's defaults: the standard page.
  assert.equal(
    studioShown(
      doc({ style: 'horizon', accent: 'photo', blocks: [gallery('blk00002')] }),
      'free',
    ),
    null,
  );
  // Every Pro style, every cover it offers, lands on a cover Classic offers.
  for (const style of STUDIO_STYLE_IDS.filter(
    (s) => STUDIO_STYLES[s].plan === 'pro',
  ))
    for (const cover of STUDIO_STYLES[style].covers) {
      const shown = studioShown(doc({ style, cover, mode: 'dark' }), 'free');
      assert.equal(shown.style, 'classic');
      assert.ok(STUDIO_STYLES.classic.covers.includes(shown.cover));
    }
});

test('a lapsed free style keeps its style and drops the photo accent and Pro blocks', () => {
  const blocks = [heading('blk00001'), gallery('blk00002'), quote('blk00003')];
  assert.deepEqual(
    studioShown(
      doc({ style: 'journal', accent: 'photo', mode: 'dark', blocks }),
      'free',
    ),
    doc({
      style: 'journal',
      accent: null,
      mode: 'dark',
      blocks: [heading('blk00001'), quote('blk00003')],
    }),
  );
  const linen = doc({ style: 'linen', accent: 'green', cover: 'plain' });
  assert.equal(
    studioShown(linen, 'free'),
    linen,
    'nothing hidden: the same document',
  );
  // A Classic page whose only choices were Pro ones is the standard page.
  assert.equal(
    studioShown(
      doc({ style: 'classic', accent: 'photo', blocks: [video('blk00004')] }),
      'free',
    ),
    null,
  );
});

test('Free shows only text and quote blocks: a kind outside that list never leaks', () => {
  // The supporter wall is not Pro-listed (STUDIO_PRO_BLOCKS) and is refused for now; §12.5 lets
  // Free show text and quote only, so any other kind stays hidden on Free.
  const supporters = { id: 'blk00009', kind: 'supporters' };
  for (const style of ['journal', 'stage']) {
    const shown = studioShown(
      doc({
        style,
        blocks: [heading('blk00001'), supporters, quote('blk00003')],
      }),
      'free',
    );
    assert.deepEqual(
      shown.blocks.map((b) => b.kind),
      ['text', 'quote'],
      style,
    );
  }
  assert.equal(
    studioShown(doc({ style: 'classic', blocks: [supporters] }), 'free'),
    null,
  );
  // Pro shows the document as it is.
  const pro = doc({ blocks: [supporters] });
  assert.equal(studioShown(pro, 'pro'), pro);
});

test('what a Free page shows never holds anything Pro, and is never the Classic default', () => {
  fc.assert(
    fc.property(
      studioDocumentArb(),
      fc.constantFrom('free', 'pro'),
      (d, plan) => {
        const shown = studioShown(d, plan);
        if (shown === null) return true;
        if (isClassicDefault(shown)) return false;
        if (plan === 'pro') return shown === d;
        const pro = proItemsOf(shown);
        return !pro.style && !pro.photoAccent && pro.blockIds.length === 0;
      },
    ),
    { seed: seed(), numRuns: runs(200) },
  );
});

test('Classic with every choice back at its default is the standard page', () => {
  // Review Focus 4: TipMe purple (accent null), light, Your cover, every block removed.
  const chosen = doc({
    style: 'classic',
    accent: 'violet',
    mode: 'dark',
    cover: 'gradient',
    blocks: [heading('blk00001'), quote('blk00002')],
  });
  assert.notEqual(studioShown(chosen, 'pro'), null);
  const back = {
    ...chosen,
    accent: null,
    mode: 'light',
    cover: 'yours',
    blocks: [],
  };
  assert.equal(isClassicDefault(back), true);
  for (const plan of ['free', 'pro'])
    assert.equal(studioShown(back, plan), null);
});

test('a Free save may keep or restore Pro items held by the stored draft or published version, and nothing else', () => {
  // A lapsed Pro draft: Stage with the photo accent, a gallery and a video.
  const draft = doc({
    style: 'stage',
    accent: 'photo',
    blocks: [heading('blk00001'), gallery('blk00002'), video('blk00003')],
  });
  const published = doc({
    style: 'clear',
    blocks: [heading('blk00001'), gallery('blk00009', [IMG3])],
  });
  const held = { draft, published };
  const refused = (next, h = held) => studioDraftRefusal(next, h, 'free');
  const ok = (next, h = held) => assert.equal(refused(next, h), null);
  const no = (next, h = held) =>
    assert.equal(refused(next, h), 'STUDIO_PRO_REQUIRED');
  // Pro: nothing is refused.
  assert.equal(
    studioDraftRefusal(
      doc({ style: 'horizon', accent: 'photo', blocks: [gallery('blk00007')] }),
      { draft: null, published: null },
      'pro',
    ),
    null,
  );
  // Reorder, edit text (in a held gallery too), remove: allowed.
  ok({
    ...draft,
    blocks: [video('blk00003'), gallery('blk00002'), heading('blk00001')],
  });
  ok({
    ...draft,
    blocks: [
      heading('blk00001', 'Edited'),
      gallery('blk00002', [IMG2, IMG1], 'Edited description'),
      { ...video('blk00003'), caption: 'Live in Yaba' },
    ],
  });
  ok({ ...draft, blocks: [heading('blk00001')] });
  ok({ ...draft, blocks: [gallery('blk00002', [IMG1])] });
  ok(draft);
  // Leaving the Pro style or accent, and coming back to what is held (undo): allowed.
  ok({ ...draft, style: 'clear', accent: 'blue' });
  ok({ ...draft, style: 'stage', accent: 'photo' });
  // Adding: a new gallery id, a new photo in a held gallery, another video link, a Pro style or the
  // photo accent neither version holds: refused.
  no({ ...draft, blocks: [...draft.blocks, gallery('blk00004')] });
  no({
    ...draft,
    blocks: [heading('blk00001'), gallery('blk00002', [IMG1, IMG2, IMG3])],
  });
  no({
    ...draft,
    blocks: [{ ...video('blk00003'), url: 'https://youtu.be/aaaaaaaaaaa' }],
  });
  no({ ...draft, style: 'horizon' });
  no({
    ...draft,
    blocks: [{ ...gallery('blk00002'), kind: 'photo', imageId: IMG1, alt: '' }],
  });
  const clearDraft = { draft: doc({ style: 'clear' }), published: null };
  no(doc({ style: 'stage' }), clearDraft);
  no(doc({ accent: 'photo' }), clearDraft);
  no(doc({ blocks: [gallery('blk00002')] }), clearDraft);
  // Re-adding a gallery the published version holds: allowed; one neither holds: refused.
  ok({ ...draft, blocks: [...draft.blocks, gallery('blk00009', [IMG3])] });
  no({ ...draft, blocks: [...draft.blocks, gallery('blk00010', [IMG3])] });
  // Free blocks and free styles are always fine.
  ok(
    doc({ style: 'linen', blocks: [quote('blk00011'), paragraph('blk00012')] }),
    {
      draft: null,
      published: null,
    },
  );
});

test('every Pro block kind is gated on Free', () => {
  const none = { draft: null, published: null };
  const samples = {
    photo: { id: 'blk00001', kind: 'photo', imageId: IMG1, alt: 'A photo' },
    gallery: gallery('blk00001'),
    video: video('blk00001'),
    services: {
      id: 'blk00001',
      kind: 'services',
      items: [{ name: 'Fade', priceMinor: '500000' }],
    },
    events: {
      id: 'blk00001',
      kind: 'events',
      items: [{ date: '2099-01-01', title: 'Show' }],
    },
  };
  assert.deepEqual(Object.keys(samples).sort(), [...STUDIO_PRO_BLOCKS].sort());
  for (const [kind, block] of Object.entries(samples)) {
    assert.equal(
      studioDraftRefusal(doc({ blocks: [block] }), none, 'free'),
      'STUDIO_PRO_REQUIRED',
      kind,
    );
    // Held: words may change, nothing may be added.
    const held = { draft: doc({ blocks: [block] }), published: null };
    assert.equal(
      studioDraftRefusal(doc({ blocks: [block] }), held, 'free'),
      null,
      kind,
    );
    if ('items' in block) {
      const more = { ...block, items: [...block.items, block.items[0]] };
      assert.equal(
        studioDraftRefusal(doc({ blocks: [more] }), held, 'free'),
        'STUDIO_PRO_REQUIRED',
        `${kind}: an added item`,
      );
      const edited = {
        ...block,
        items: block.items.map((i) => ({
          ...i,
          ...('name' in i ? { name: 'Line-up' } : { title: 'Gig' }),
        })),
      };
      assert.equal(
        studioDraftRefusal(doc({ blocks: [edited] }), held, 'free'),
        null,
        `${kind}: edited words`,
      );
    }
  }
});

test('a draft save takes a v2 document only; a v1 draft is refused (ruling R1, PR 4a)', () => {
  assert.equal(
    studioDraftSchema.safeParse({
      rev: 1,
      draft: doc({ style: 'journal', blocks: [heading('blk00001')] }),
    }).success,
    true,
  );
  for (const bad of [
    { rev: 0, draft: KEMI },
    { rev: 0, draft: { ...doc(), v: 3 } },
    { rev: 0, draft: { ...doc(), css: 'x' } },
    { rev: 0, draft: { ...doc(), style: 'sprint', cover: 'gradient' } },
    { rev: 0, draft: doc(), extra: true },
  ])
    assert.equal(
      studioDraftSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad).slice(0, 60),
    );
});

// What a refused Free save may keep (Task 15, R4): the editor and the server judge "held" with the
// same function, so an undo the server refuses is repaired to exactly what it would accept.
test('what a Free save may keep: each Pro part goes back to its held version, or goes when nothing holds it', () => {
  const free = (next, held) => studioKeepHeld(next, held, 'free');
  // A gallery restored beyond what is held goes back to the held gallery, not away.
  const saved = doc({
    blocks: [heading('blk00001'), gallery('blk00002', [IMG1])],
  });
  const sent = doc({
    blocks: [heading('blk00001', 'Typed'), gallery('blk00002', [IMG1, IMG2])],
  });
  assert.deepEqual(free(sent, { draft: saved, published: null }), {
    ...sent,
    blocks: [heading('blk00001', 'Typed'), gallery('blk00002', [IMG1])],
  });
  // A photo whose image changed goes back to the held photo.
  const photo = (imageId) => ({
    id: 'blk00003',
    kind: 'photo',
    imageId,
    alt: 'Me',
  });
  assert.deepEqual(
    free(doc({ blocks: [photo(IMG2)] }), {
      draft: doc({ blocks: [photo(IMG1)] }),
      published: null,
    }).blocks,
    [photo(IMG1)],
  );
  // A video link that changed goes back to the held link.
  const held = { draft: doc({ blocks: [video('blk00004')] }), published: null };
  assert.deepEqual(
    free(
      doc({
        blocks: [{ ...video('blk00004'), url: 'https://youtu.be/aaaaaaaaaaa' }],
      }),
      held,
    ).blocks,
    [video('blk00004')],
  );
  // Held only by the published version: kept, while a Pro style in the same send goes back to the
  // stored draft's style (its cover kept where offered) and the photo accent to the draft's accent.
  const v = video('blk00005');
  const both = {
    draft: doc({
      style: 'clear',
      accent: 'blue',
      blocks: [heading('blk00001')],
    }),
    published: doc({ style: 'clear', blocks: [v] }),
  };
  assert.deepEqual(
    free(
      doc({
        style: 'stage',
        accent: 'photo',
        cover: 'gradient',
        blocks: [heading('blk00001'), v],
      }),
      both,
    ),
    doc({
      style: 'clear',
      accent: 'blue',
      cover: 'gradient',
      blocks: [heading('blk00001'), v],
    }),
  );
  // A Pro block nothing holds goes; free blocks always stay.
  assert.deepEqual(
    free(doc({ blocks: [quote('blk00006'), gallery('blk00007')] }), {
      draft: doc(),
      published: null,
    }).blocks,
    [quote('blk00006')],
  );
  // Nothing to refuse: the same document back. Pro keeps everything.
  assert.equal(free(saved, { draft: saved, published: null }), saved);
  assert.equal(
    studioKeepHeld(sent, { draft: null, published: null }, 'pro'),
    sent,
  );
});

test('what a Free save may keep is always accepted, and refusal means something had to go', () => {
  fc.assert(
    fc.property(
      studioDocumentArb(),
      studioDocumentArb(),
      fc.option(studioDocumentArb(), { nil: null }),
      (next, draft, published) => {
        const held = { draft, published };
        const kept = studioKeepHeld(next, held, 'free');
        assert.equal(studioDraftRefusal(kept, held, 'free'), null);
        assert.equal(
          studioDraftRefusal(next, held, 'free') === null,
          kept === next,
        );
      },
    ),
    { seed: seed(), numRuns: runs(300) },
  );
});

// ---------------------------------------------------------------------------------------------
// The template fields on Free (templates design §7.5, §14.4; plan ruling T4, pre-flight P-1):
// `template`, `tipLabel` and `linkLabels` are kept or taken back together, as one unit.

const SPOTIFY = 'https://open.spotify.com/artist/kemi';
const YOUTUBE = 'https://youtube.com/@kemi';
const music = (extra = {}) =>
  doc({
    style: 'creator',
    accent: 'rose',
    mode: 'dark',
    blocks: [heading('blk00001'), quote('blk00002')],
    template: 'musician',
    tipLabel: 'support-my-music',
    linkLabels: [
      { link: SPOTIFY, label: 'listen-spotify' },
      { link: YOUTUBE, label: 'watch-youtube' },
    ],
    ...extra,
  });
const bare = withoutTemplateFields;
const freeRefusal = (next, held) => studioDraftRefusal(next, held, 'free');

test('Free may keep a held template and its labels unchanged', () => {
  const held = { draft: music(), published: null };
  // A block edit only: the same trio as the stored draft.
  const next = music({
    blocks: [heading('blk00001', 'Edited'), quote('blk00002')],
  });
  assert.equal(freeRefusal(next, held), null);
  assert.equal(studioKeepHeld(next, held, 'free'), next);
  // Held by the published version only (the draft was discarded or moved on): kept too.
  assert.equal(
    freeRefusal(next, { draft: bare(music()), published: music() }),
    null,
  );
  // A free style with the trio stored (switching style hides it, §7.4): kept.
  const clear = music({ style: 'clear', accent: 'blue' });
  assert.equal(freeRefusal(clear, { draft: clear, published: null }), null);
  // No trio on either side: nothing to judge.
  assert.equal(freeRefusal(doc(), { draft: doc(), published: null }), null);
});

test('Free may not set, swap or change a template or tip label', () => {
  const held = { draft: music(), published: music() };
  const none = { draft: bare(music()), published: null };
  for (const [why, next, h] of [
    [
      'set a template',
      music({ tipLabel: undefined, linkLabels: undefined }),
      none,
    ],
    [
      'set on a free style',
      music({ style: 'clear', accent: 'blue' }),
      { draft: doc(), published: null },
    ],
    [
      'swap the template',
      music({
        template: 'creator',
        tipLabel: 'support-my-work',
        linkLabels: [],
      }),
      held,
    ],
    ['change the tip label', music({ tipLabel: 'show-some-love' }), held],
    [
      'set a tip label',
      music({ tipLabel: 'show-some-love' }),
      { draft: music({ tipLabel: null }), published: null },
    ],
  ]) {
    const clean = JSON.parse(JSON.stringify(next));
    assert.equal(freeRefusal(clean, h), 'STUDIO_PRO_REQUIRED', why);
    // What may be kept is the stored draft's trio, whole.
    const kept = studioKeepHeld(clean, h, 'free');
    for (const key of ['template', 'tipLabel', 'linkLabels'])
      assert.deepEqual(kept[key], h.draft[key], `${why}: ${key}`);
    assert.equal(studioDocumentSchema.safeParse(kept).success, true, why);
  }
  // Pro changes anything.
  assert.equal(
    studioDraftRefusal(
      music({
        template: 'creator',
        tipLabel: 'support-my-work',
        linkLabels: [],
      }),
      held,
      'pro',
    ),
    null,
  );
});

// Ruling T2-M2 (fix round 1): removing is not adding. On Free, taking a held template off, or
// putting the Tip wording back to the template's default, is a removal and saves.
test('Free may remove a held template or put its Tip wording back to the default', () => {
  const held = { draft: music(), published: music() };
  for (const [why, next] of [
    ['no template, keys gone', bare(music())],
    ['no template, null', { ...bare(music()), template: null }],
    ['the default Tip wording (null)', music({ tipLabel: null })],
    ['the default Tip wording (absent)', music({ tipLabel: undefined })],
    [
      'the default Tip wording, fewer row labels',
      music({ tipLabel: null, linkLabels: [music().linkLabels[1]] }),
    ],
  ]) {
    const clean = JSON.parse(JSON.stringify(next));
    assert.equal(freeRefusal(clean, held), null, why);
    assert.equal(studioKeepHeld(clean, held, 'free'), clean, why);
  }
  // A held page with no draft row at all still saves without a template.
  assert.equal(
    freeRefusal(bare(music()), { draft: null, published: music() }),
    null,
  );
  // Removing is not a back door: another template, or a non-default wording the held versions
  // lack, is still refused.
  assert.equal(
    freeRefusal(
      music({ template: 'creator', tipLabel: null, linkLabels: [] }),
      held,
    ),
    'STUDIO_PRO_REQUIRED',
  );
  assert.equal(
    freeRefusal(music({ tipLabel: 'show-some-love' }), {
      draft: music({ tipLabel: null }),
      published: null,
    }),
    'STUDIO_PRO_REQUIRED',
  );
});

test('Free may drop link-label entries but not add one', () => {
  const held = { draft: music(), published: null };
  const [spotify, youtube] = music().linkLabels;
  for (const linkLabels of [[spotify], [youtube], [], [youtube, spotify]])
    assert.equal(
      freeRefusal(music({ linkLabels }), held),
      null,
      JSON.stringify(linkLabels),
    );
  // Dropping the list itself: the same as an empty one.
  assert.equal(freeRefusal(music({ linkLabels: undefined }), held), null);
  for (const linkLabels of [
    [spotify, youtube, { link: 'https://kemi.ng', label: 'book-me' }],
    [{ link: SPOTIFY, label: 'stream-new-song' }],
    [{ link: YOUTUBE, label: 'watch-videos' }, spotify],
  ])
    assert.equal(
      freeRefusal(music({ linkLabels }), held),
      'STUDIO_PRO_REQUIRED',
      JSON.stringify(linkLabels),
    );
  // A subset of the published version's, while the draft holds another set: kept.
  assert.equal(
    freeRefusal(music({ linkLabels: [youtube] }), {
      draft: music({ linkLabels: [spotify] }),
      published: music(),
    }),
    null,
  );
  // The trio is one unit: the draft's template with the published version's entries is refused
  // when the two versions differ in template (ruling P-1).
  assert.equal(
    freeRefusal(music({ linkLabels: [youtube] }), {
      draft: music({ linkLabels: [] }),
      published: music({ tipLabel: 'show-some-love' }),
    }),
    'STUDIO_PRO_REQUIRED',
  );
});

test('a Free save that leaves a template preview carries no template field', () => {
  // A Free person previews Musician (§9.4: nothing saved), then picks Clear. The editor's next
  // document is Clear with the musician fields still on it; the stored draft has none.
  const held = {
    draft: doc({ blocks: [heading('blk00001')] }),
    published: null,
  };
  const next = music({
    style: 'clear',
    accent: null,
    mode: 'light',
    blocks: [heading('blk00001')],
  });
  assert.equal(freeRefusal(next, held), 'STUDIO_PRO_REQUIRED');
  const repaired = studioKeepHeld(next, held, 'free');
  for (const key of ['template', 'tipLabel', 'linkLabels'])
    assert.equal(key in repaired, false, key);
  assert.deepEqual(repaired, bare(next));
  // The editor's repaired save is accepted, and is a document the schema takes.
  assert.equal(freeRefusal(repaired, held), null);
  assert.equal(studioDocumentSchema.safeParse(repaired).success, true);
});

test('Pro saves anything the schema takes', () => {
  const none = { draft: null, published: null };
  for (const next of [
    music(),
    music({
      template: 'creator',
      tipLabel: 'fuel-my-next-video',
      linkLabels: [],
    }),
    music({ style: 'clear', accent: 'blue' }),
    bare(music()),
  ]) {
    assert.equal(studioDraftRefusal(next, none, 'pro'), null);
    assert.equal(studioKeepHeld(next, none, 'pro'), next);
  }
});

test('with template fields, what a Free save may keep is accepted, schema-valid, and next itself when nothing goes', () => {
  const valid = studioDocumentWithTemplateArb().map((d) =>
    resolveStudio(d, TODAY),
  );
  fc.assert(
    fc.property(
      valid,
      valid,
      fc.option(valid, { nil: null }),
      (next, draft, published) => {
        const held = { draft, published };
        const kept = studioKeepHeld(next, held, 'free');
        assert.equal(studioDraftRefusal(kept, held, 'free'), null);
        assert.equal(
          studioDraftRefusal(next, held, 'free') === null,
          kept === next,
        );
        assert.equal(studioDocumentSchema.safeParse(kept).success, true);
      },
    ),
    { seed: seed(), numRuns: runs(300) },
  );
});
