import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADULT_PLATFORMS,
  AMOUNT_GLYPH,
  PILL_TEXT_MAX,
  SEND_A_TIP_FRAME_WIDTH,
  TIP_SEPARATOR_WIDTH,
  SOCIAL_PLATFORM_KEYS,
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_IDS,
  LINK_LABELS,
  TEMPLATE_COPY,
  TIP_LABEL_WIDTH,
  accentValues,
  amountWidth,
  contrastRatio,
  labelOptions,
  starterHints,
  studioContrastPairs,
  studioTokens,
  templateView,
  tipPillFits,
  tipWords,
  pillFits,
  visibleLinks,
} from '../dist/index.js';

const T = STUDIO_TEMPLATES;

test('six templates in the catalogue order, each on Creator or Professional with a curated accent or none', () => {
  assert.deepEqual(STUDIO_TEMPLATE_IDS, [
    'personal',
    'musician',
    'creator',
    'consultant',
    'seller',
    'creative',
  ]);
  assert.deepEqual(Object.keys(T), [...STUDIO_TEMPLATE_IDS]);
  const looks = {
    personal: ['creator', 'green', 'light'],
    musician: ['creator', 'rose', 'dark'],
    creator: ['creator', null, 'dark'],
    consultant: ['professional', 'ink', 'light'],
    seller: ['professional', 'blue', 'light'],
    creative: ['professional', 'violet', 'light'],
  };
  for (const id of STUDIO_TEMPLATE_IDS) {
    const t = T[id];
    assert.equal(t.id, id);
    assert.equal(t.audience, 'personal');
    assert.ok(['creator', 'professional'].includes(t.style), id);
    assert.ok(t.accent === null || t.accent !== 'photo', id);
    assert.deepEqual([t.style, t.accent, t.mode], looks[id], id);
  }
  const rows = {
    personal: {
      suggested: ['my-photos', 'travel-diaries', 'watch-videos'],
      also: [
        'follow-instagram',
        'follow-tiktok',
        'watch-youtube',
        'behind-the-scenes',
        'my-blog',
        'read-newsletter',
        'join-community',
        'say-hello',
      ],
    },
    musician: {
      suggested: [
        'stream-new-song',
        'listen-spotify',
        'listen-audiomack',
        'follow-instagram',
      ],
      also: [
        'listen-applemusic',
        'listen-boomplay',
        'listen-soundcloud',
        'watch-youtube',
        'watch-videos',
        'watch-live',
        'behind-the-scenes',
        'follow-tiktok',
        'book-me',
        'join-community',
        'support-patreon',
      ],
    },
    creator: {
      suggested: ['watch-youtube', 'watch-live', 'support-patreon'],
      also: [
        'watch-videos',
        'behind-the-scenes',
        'follow-instagram',
        'follow-tiktok',
        'join-community',
        'join-channel',
        'read-newsletter',
        'shop-all',
      ],
    },
    consultant: {
      suggested: ['book-a-call', 'view-services', 'connect-linkedin'],
      also: [
        'book-a-session',
        'get-in-touch',
        'say-hello',
        'read-articles',
        'my-blog',
        'read-newsletter',
      ],
    },
    seller: {
      suggested: ['shop-all', 'visit-store', 'track-order', 'contact-support'],
      also: [
        'get-in-touch',
        'follow-instagram',
        'follow-tiktok',
        'join-channel',
      ],
    },
    creative: {
      suggested: ['my-portfolio', 'view-services', 'shop-prints'],
      also: [
        'my-photos',
        'book-a-session',
        'book-me',
        'get-in-touch',
        'follow-instagram',
        'behind-the-scenes',
        'read-articles',
      ],
    },
  };
  for (const id of STUDIO_TEMPLATE_IDS) {
    assert.deepEqual(
      T[id].suggestedRows,
      rows[id].suggested,
      `${id} suggested`,
    );
    assert.deepEqual(
      T[id].linkLabels,
      [...rows[id].suggested, ...rows[id].also],
      `${id} labels`,
    );
  }
});

test("every template's starter is at most 6 empty-able blocks with known hints", () => {
  const h = { kind: 'text', variant: 'heading' };
  const p = { kind: 'text', variant: 'paragraph' };
  const shape = {
    personal: [{ ...h, hint: 'moments' }, { kind: 'gallery' }, p],
    musician: [
      { ...h, hint: 'my-music' },
      { kind: 'gallery' },
      { ...h, hint: 'upcoming-shows' },
      { kind: 'events' },
      { kind: 'quote' },
    ],
    creator: [
      { ...h, hint: 'my-work' },
      { kind: 'gallery' },
      { ...h, hint: 'about-me' },
      p,
      { kind: 'quote' },
    ],
    consultant: [
      { ...h, hint: 'about-me' },
      p,
      { ...h, hint: 'what-i-offer' },
      { kind: 'services' },
    ],
    seller: [
      { ...h, hint: 'new-in' },
      { kind: 'gallery' },
      { ...h, hint: 'about-brand' },
      p,
    ],
    creative: [
      { ...h, hint: 'my-portfolio' },
      { kind: 'gallery' },
      { ...h, hint: 'what-i-offer' },
      { kind: 'services' },
      { kind: 'quote' },
    ],
  };
  for (const id of STUDIO_TEMPLATE_IDS) {
    const { starter } = T[id];
    assert.ok(starter.length <= 6, id);
    assert.deepEqual(starter, shape[id], id);
    for (const b of starter) {
      assert.ok(
        ['text', 'quote', 'gallery', 'services', 'events'].includes(b.kind),
        id,
      );
      if (b.hint) assert.ok(b.hint in TEMPLATE_COPY.hint, `${id} ${b.hint}`);
    }
  }
  assert.deepEqual(Object.keys(TEMPLATE_COPY.hint).sort(), [
    'about-brand',
    'about-me',
    'moments',
    'my-music',
    'my-portfolio',
    'my-work',
    'new-in',
    'upcoming-shows',
    'what-i-offer',
  ]);
});

test("suggested rows sit inside each template's link labels, and tip labels are §7.2's lists, default first", () => {
  for (const id of STUDIO_TEMPLATE_IDS) {
    for (const r of T[id].suggestedRows)
      assert.ok(T[id].linkLabels.includes(r), `${id} ${r}`);
    for (const l of T[id].linkLabels) assert.ok(l in LINK_LABELS, `${id} ${l}`);
    assert.equal(new Set(T[id].linkLabels).size, T[id].linkLabels.length, id);
  }
  assert.deepEqual(
    Object.fromEntries(STUDIO_TEMPLATE_IDS.map((id) => [id, T[id].tipLabels])),
    {
      personal: [
        'appreciate-me',
        'support-my-work',
        'send-some-love',
        'say-thank-you',
      ],
      musician: [
        'tip-the-artist',
        'support-my-music',
        'support-my-work',
        'show-some-love',
      ],
      creator: [
        'support-my-work',
        'support-my-content',
        'fuel-my-next-video',
        'appreciate-me',
      ],
      consultant: ['send-a-tip', 'say-thank-you', 'appreciate-my-work'],
      seller: ['support-our-brand', 'send-a-tip', 'say-thank-you'],
      creative: ['support-my-art', 'send-a-tip', 'appreciate-my-work'],
    },
  );
});

test('every link label names real sites and no adult site', () => {
  assert.equal(Object.keys(LINK_LABELS).length, 33);
  assert.deepEqual(
    Object.keys(LINK_LABELS).sort(),
    Object.keys(TEMPLATE_COPY.link).sort(),
  );
  for (const [id, { sites }] of Object.entries(LINK_LABELS)) {
    assert.ok(sites.length > 0, id);
    for (const s of sites) {
      assert.ok(SOCIAL_PLATFORM_KEYS.includes(s), `${id} ${s}`);
      assert.ok(!ADULT_PLATFORMS.includes(s), `${id} ${s}`);
    }
  }
  assert.deepEqual(LINK_LABELS['read-articles'].sites, [
    'substack',
    'linkedin',
    'website',
  ]);
  const glyphs = {
    'join-community': 'people',
    'join-channel': 'people',
    'read-newsletter': 'pen',
    'read-articles': 'pen',
    'my-blog': 'pen',
    'my-portfolio': 'grid',
    'my-photos': 'image',
    'travel-diaries': 'plane',
    'book-a-call': 'calendar',
    'book-me': 'calendar',
    'book-a-session': 'calendar',
    'view-services': 'grid',
    'get-in-touch': 'chat',
    'say-hello': 'chat',
    'shop-all': 'bag',
    'visit-store': 'bag',
    'shop-prints': 'bag',
    'track-order': 'truck',
    'contact-support': 'headset',
  };
  for (const [id, { glyph }] of Object.entries(LINK_LABELS))
    assert.equal(glyph, glyphs[id], id);
  assert.deepEqual(LINK_LABELS['stream-new-song'].sites, [
    'spotify',
    'applemusic',
    'audiomack',
    'boomplay',
    'soundcloud',
    'youtube',
  ]);
  assert.deepEqual(LINK_LABELS['shop-all'].sites, [
    'website',
    'selar',
    'instagram',
  ]);
});

test("labelOptions keeps a label off a site it can't promise", () => {
  assert.deepEqual(labelOptions('musician', 'youtube'), [
    'stream-new-song',
    'watch-youtube',
    'watch-videos',
    'watch-live',
    'behind-the-scenes',
  ]);
  assert.deepEqual(labelOptions('consultant', 'spotify'), []);
  // The template's own list order, not the catalogue's (ruling P-8).
  assert.deepEqual(labelOptions('musician', 'spotify'), [
    'stream-new-song',
    'listen-spotify',
  ]);
});

test('character guards hold', () => {
  for (const [id, text] of Object.entries(TEMPLATE_COPY.link))
    assert.ok(text.length <= 22, `${id}: ${text}`);
  for (const [id, { line }] of Object.entries(TEMPLATE_COPY.tip))
    assert.ok(line.length <= 20, `${id}: ${line}`);
  for (const id of STUDIO_TEMPLATE_IDS) {
    assert.ok(TEMPLATE_COPY.name[id].length <= 22, id);
    assert.ok(TEMPLATE_COPY.describe[id].length <= 48, id);
  }
  assert.equal(Object.keys(TEMPLATE_COPY.tip).length, 13);
  assert.deepEqual(
    Object.keys(TEMPLATE_COPY.tip).sort(),
    Object.keys(TIP_LABEL_WIDTH).sort(),
  );
});

test('the words are the spec table, word for word', () => {
  assert.deepEqual(TEMPLATE_COPY.name, {
    personal: 'Personal and lifestyle',
    musician: 'Musician',
    creator: 'Content creator',
    consultant: 'Consultant',
    seller: 'Seller',
    creative: 'Artist or designer',
  });
  assert.equal(
    TEMPLATE_COPY.describe.musician,
    'Your music, shows and where to stream',
  );
  assert.equal(TEMPLATE_COPY.link['book-a-call'], 'Book a call');
  assert.equal(TEMPLATE_COPY.link['track-order'], 'Track your order');
  // The owner's option A (3 Dec 2026): the three labels over 152 px, shortened.
  assert.equal(TEMPLATE_COPY.link['listen-applemusic'], 'Apple Music');
  assert.equal(TEMPLATE_COPY.link['listen-soundcloud'], 'SoundCloud');
  assert.equal(TEMPLATE_COPY.link['support-patreon'], 'My Patreon');
  assert.equal(TEMPLATE_COPY.link['contact-support'], 'Contact support');
  assert.equal(
    TEMPLATE_COPY.tip['fuel-my-next-video'].line,
    'Fuel my next video',
  );
  assert.equal(TEMPLATE_COPY.hint['about-brand'], 'e.g. About our brand');
  assert.equal(
    TEMPLATE_COPY.tip['tip-the-artist'].withAmount('₦2,000'),
    'Tip the artist · ₦2,000',
  );
  assert.equal(
    TEMPLATE_COPY.tip['send-a-tip'].withAmount('₦2,000'),
    'Send a ₦2,000 tip',
  );
});

test('no template word is banned, names the payment provider or claims approval', () => {
  const all = [];
  const push = (where, s) => all.push([where, s]);
  for (const [k, v] of Object.entries(TEMPLATE_COPY.name)) push(`name ${k}`, v);
  for (const [k, v] of Object.entries(TEMPLATE_COPY.describe))
    push(`describe ${k}`, v);
  for (const [k, v] of Object.entries(TEMPLATE_COPY.hint)) push(`hint ${k}`, v);
  for (const [k, v] of Object.entries(TEMPLATE_COPY.link)) {
    push(`link ${k}`, v);
    assert.doesNotMatch(v, /\b(pay|checkout)\b/i, `link ${k}`);
  }
  for (const [k, v] of Object.entries(TEMPLATE_COPY.tip)) {
    push(`tip ${k}`, v.line);
    push(`tip ${k} withAmount`, v.withAmount('₦2,000'));
    assert.doesNotMatch(
      v.line,
      /\b(donate|donation|buy|pay|order|checkout|price)\b/i,
      `tip ${k}`,
    );
  }
  assert.ok(all.length > 60);
  for (const [where, s] of all) {
    assert.doesNotMatch(s, /bachs/i, where);
    assert.doesNotMatch(
      s,
      /\b(verified|licensed|regulated|approved|certified)\b/i,
      where,
    );
  }
});

test("the pill rule holds at the real Studio Inter widths (departs from §8.1's examples, which were measured on an unloaded font)", () => {
  // Fits with the amount; flips to label-only; and the boundary either side (PILL_TEXT_MAX 192,
  // measured from the built pill in Task 4: "Tip the artist · ₦20,000", 187.5 px, now fits).
  assert.equal(tipPillFits('tip-the-artist', '₦2,000'), true);
  assert.equal(tipPillFits('support-my-work', '₦2,000'), false);
  assert.equal(tipPillFits('tip-the-artist', '₦20,000'), true);
  assert.equal(tipPillFits('tip-the-artist', '₦200,000'), false);
  assert.equal(tipPillFits('say-thank-you', '₦2,000'), true);
  assert.equal(tipPillFits('say-thank-you', '₦20,000'), false);
  assert.equal(tipPillFits('send-a-tip', '₦1,000,000'), true);
  assert.equal(tipPillFits('send-a-tip', '₦10,000,000'), false);
  for (const label of Object.keys(TIP_LABEL_WIDTH))
    assert.equal(tipPillFits(label, '₦9,999,999,999.99'), false, label);
  // Glyph widths are the measured ones: ₦2,000 is one naira, four digits and a comma.
  assert.ok(
    Math.abs(
      amountWidth('₦2,000') -
        (AMOUNT_GLYPH.naira + 4 * AMOUNT_GLYPH.digit + AMOUNT_GLYPH.mark),
    ) < 1e-9,
  );
  assert.ok(Math.abs(amountWidth('₦2,000') - 60.5) < 0.01);
  assert.ok(
    Math.abs(
      amountWidth('₦9,999,999,999.99') - (12.78 + 12 * 10.83 + 4 * 4.4),
    ) < 0.01,
  );
  // The boundary is the constant, pinned to the pill measured at 320 (ruling P-10).
  assert.equal(PILL_TEXT_MAX, 192);
  assert.equal(
    tipPillFits('tip-the-artist', '₦20,000'),
    TIP_LABEL_WIDTH['tip-the-artist'] +
      TIP_SEPARATOR_WIDTH +
      amountWidth('₦20,000') <=
      PILL_TEXT_MAX,
  );
  assert.equal(
    tipPillFits('send-a-tip', '₦1,000,000'),
    SEND_A_TIP_FRAME_WIDTH + amountWidth('₦1,000,000') <= PILL_TEXT_MAX,
  );
  // Real, measured widths (Task 3 re-checks them in Chromium to 0.5 px).
  assert.ok(Math.abs(TIP_LABEL_WIDTH['tip-the-artist'] - 102.14) < 0.01);
  assert.ok(Math.abs(TIP_LABEL_WIDTH['appreciate-my-work'] - 162.2) < 0.01);
});

// Ruling T4-c: the server hands the tip form one label's words, split around the amount, and the
// px they take beside it, so the public page ships no word table.
test('tipWords gives a label its line, the words around the amount and their width', () => {
  assert.deepEqual(tipWords('send-a-tip'), {
    line: 'Send a tip',
    before: 'Send a ',
    after: ' tip',
    frame: SEND_A_TIP_FRAME_WIDTH,
  });
  assert.deepEqual(tipWords('tip-the-artist'), {
    line: 'Tip the artist',
    before: 'Tip the artist · ',
    after: '',
    frame: TIP_LABEL_WIDTH['tip-the-artist'] + TIP_SEPARATOR_WIDTH,
  });
  for (const label of Object.keys(TIP_LABEL_WIDTH)) {
    const w = tipWords(label);
    assert.equal(
      `${w.before}₦2,000${w.after}`,
      TEMPLATE_COPY.tip[label].withAmount('₦2,000'),
      label,
    );
    for (const amount of [
      '₦2,000',
      '₦20,000',
      '₦1,000,000',
      '₦9,999,999,999.99',
    ])
      assert.equal(
        pillFits(w.frame, amount),
        tipPillFits(label, amount),
        label,
      );
  }
});

test("every template's style, accent and mode is proven", () => {
  for (const id of STUDIO_TEMPLATE_IDS) {
    const { style, accent, mode } = T[id];
    // Built as the Creator/Professional exhaustive test builds it.
    const tip =
      style === 'creator'
        ? (() => {
            const t = studioTokens(style, accent)[mode];
            return { fill: t.deep, label: t.deepLabel };
          })()
        : undefined;
    const pairs = studioContrastPairs(
      style,
      accentValues(style, accent, mode),
      mode,
      tip,
    );
    assert.ok(pairs.length >= 11, id);
    for (const p of pairs)
      assert.ok(
        contrastRatio(p.fg, p.bg) >= p.min,
        `${id}: ${p.name} ${contrastRatio(p.fg, p.bg).toFixed(2)} < ${p.min}`,
      );
  }
});

// ---------------------------------------------------------------------------------------------
// templateView (plan ruling T3) and the starter-hint matcher (§9.2)

const page = (extra = {}) => ({
  v: 2,
  style: 'creator',
  accent: 'rose',
  mode: 'dark',
  cover: 'yours',
  blocks: [],
  template: 'musician',
  ...extra,
});
const SPOTIFY = {
  platform: 'spotify',
  url: 'https://open.spotify.com/artist/kemi',
};
const YOUTUBE = { platform: 'youtube', url: 'https://www.youtube.com/@kemi' };

test("templateView is null off the template's style", () => {
  assert.equal(
    templateView(page({ style: 'clear', accent: 'blue' }), []),
    null,
  );
  assert.equal(templateView(page({ style: 'professional' }), []), null);
  assert.equal(templateView(page({ template: undefined }), []), null);
  assert.equal(templateView(page({ template: null }), []), null);
  const view = templateView(page(), []);
  assert.equal(view.template, 'musician');
  assert.equal(view.rows.size, 0);
  // Professional templates on Professional.
  assert.equal(
    templateView(page({ style: 'professional', template: 'consultant' }), [])
      .template,
    'consultant',
  );
});

test("templateView defaults the tip label to the template's first", () => {
  assert.equal(templateView(page(), []).tipLabel, 'tip-the-artist');
  assert.equal(
    templateView(page({ tipLabel: null }), []).tipLabel,
    'tip-the-artist',
  );
  assert.equal(
    templateView(page({ tipLabel: 'show-some-love' }), []).tipLabel,
    'show-some-love',
  );
});

test('templateView ignores labels whose link is missing, hidden or on another site', () => {
  const ONLYFANS = { platform: 'onlyfans', url: 'https://onlyfans.com/kemi' };
  const stored = [SPOTIFY, YOUTUBE, ONLYFANS];
  // OnlyFans with adult links off: visibleLinks hides it, so the page never renders it.
  const links = visibleLinks(stored, 'pro', { adult: false });
  assert.equal(links.length, 2);
  const view = templateView(
    page({
      linkLabels: [
        // The link was removed in Settings.
        { link: 'https://audiomack.com/kemi', label: 'listen-audiomack' },
        // A Spotify label keyed to a YouTube link.
        { link: 'https://www.youtube.com/@kemi', label: 'listen-spotify' },
        // Hidden by visibleLinks.
        { link: 'https://onlyfans.com/kemi', label: 'watch-live' },
        // Stored with a trailing slash; the link has none: the same link by linkKey.
        {
          link: 'https://open.spotify.com/artist/kemi/',
          label: 'listen-spotify',
        },
      ],
    }),
    links,
  );
  assert.deepEqual(
    [...view.rows],
    [['https://open.spotify.com/artist/kemi', 'listen-spotify']],
  );
  // A link with a trailing slash matches a stored key without one.
  const slashed = templateView(
    page({
      linkLabels: [
        { link: 'https://www.youtube.com/@kemi', label: 'watch-youtube' },
      ],
    }),
    [{ ...YOUTUBE, url: 'https://www.youtube.com/@kemi/' }],
  );
  assert.deepEqual(
    [...slashed.rows],
    [['https://www.youtube.com/@kemi', 'watch-youtube']],
  );
  // A label off the template's list never shows, even on a site it fits.
  assert.equal(
    templateView(
      page({
        linkLabels: [
          { link: 'https://www.youtube.com/@kemi', label: 'shop-all' },
        ],
      }),
      [YOUTUBE],
    ).rows.size,
    0,
  );
});

const block = (id, kind, extra = {}) => ({ id, kind, ...extra });
const MUSIC_STARTER = [
  block('s1', 'text', { variant: 'heading', text: '' }),
  block('s2', 'gallery', { images: [] }),
  block('s3', 'text', { variant: 'heading', text: '' }),
  block('s4', 'events', { items: [] }),
  block('s5', 'quote', { text: '' }),
];

test('the starter-hint matcher gives template hints only to an exact starter sequence', () => {
  const hints = (blocks, extra) => starterHints(page({ blocks, ...extra }));
  assert.deepEqual(hints(MUSIC_STARTER), {
    s1: 'my-music',
    s3: 'upcoming-shows',
  });
  // Extra blocks after the sequence keep the hints.
  assert.deepEqual(
    hints([
      ...MUSIC_STARTER,
      block('s6', 'text', { variant: 'paragraph', text: '' }),
    ]),
    { s1: 'my-music', s3: 'upcoming-shows' },
  );
  // A heading the person has filled in shows its words, not a hint (§9.2: still-empty blocks).
  assert.deepEqual(
    hints([{ ...MUSIC_STARTER[0], text: 'Songs' }, ...MUSIC_STARTER.slice(1)]),
    { s3: 'upcoming-shows' },
  );
  // Reordered, a block inserted before, a heading turned paragraph, or cut short: none.
  const [a, b, c, d, e] = MUSIC_STARTER;
  assert.deepEqual(hints([b, a, c, d, e]), {});
  assert.deepEqual(
    hints([block('s0', 'quote', { text: '' }), ...MUSIC_STARTER]),
    {},
  );
  assert.deepEqual(hints([{ ...a, variant: 'paragraph' }, b, c, d, e]), {});
  assert.deepEqual(hints([a, b, c, d]), {});
  assert.deepEqual(hints([]), {});
  // No template, an unknown one, or another template's sequence: none.
  assert.deepEqual(hints(MUSIC_STARTER, { template: undefined }), {});
  assert.deepEqual(hints(MUSIC_STARTER, { template: 'church' }), {});
  assert.deepEqual(hints(MUSIC_STARTER, { template: 'personal' }), {});
  // Every template's own starter gets each of its hints.
  for (const id of STUDIO_TEMPLATE_IDS) {
    const blocks = T[id].starter.map((s, i) =>
      s.kind === 'text'
        ? block(`b${i}`, 'text', { variant: s.variant, text: '' })
        : block(
            `b${i}`,
            s.kind,
            s.kind === 'gallery'
              ? { images: [] }
              : s.kind === 'quote'
                ? { text: '' }
                : { items: [] },
          ),
    );
    const want = Object.fromEntries(
      T[id].starter.flatMap((s, i) => (s.hint ? [[`b${i}`, s.hint]] : [])),
    );
    assert.deepEqual(starterHints(page({ template: id, blocks })), want, id);
  }
});
