import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_IDS,
  linkKey,
  studioDocumentSchema,
  tipWords,
} from '@tipme/contracts';
import { skinTipLabel } from '../src/components/tip-skin-label.ts';
import {
  TEMPLATE_UI,
  applyTemplate,
  clearTemplate,
  linkRowChoices,
  openingNotice,
  staleLabelNotices,
  suggestedEmptyRows,
  tipChoices,
  withLinkLabel,
  withTipLabel,
  withoutStaleLabels,
} from '../src/app/dashboard/studio/template-model.ts';

// The template editing model (templates design 2026-11-28 §9, §10.1; plan Task 7). Applying,
// changing or removing a template is one step that never moves, deletes or rewrites the person's
// blocks or links (owner decision 4); every word is chosen from a list, never typed.

const BLOCKS = [
  { id: 'tmpl0001', kind: 'text', variant: 'heading', text: 'New single' },
  { id: 'tmpl0002', kind: 'quote', text: 'Sang like home.' },
  { id: 'tmpl0003', kind: 'gallery', images: [] },
];
const doc = (extra = {}) => ({
  v: 2,
  style: 'clear',
  accent: 'amber',
  mode: 'light',
  cover: 'gradient',
  blocks: structuredClone(BLOCKS),
  ...extra,
});
const SPOTIFY = {
  platform: 'spotify',
  url: 'https://open.spotify.com/artist/4kemi',
};
const SPOTIFY_NEW = {
  platform: 'spotify',
  url: 'https://open.spotify.com/artist/9kemi',
};
const INSTAGRAM = {
  platform: 'instagram',
  url: 'https://instagram.com/kemisings',
};
const YOUTUBE = {
  platform: 'youtube',
  url: 'https://youtube.com/@kemisings',
};
const label = (link, id) => ({ link: linkKey(link.url), label: id });
const valid = (d) => {
  const parsed = studioDocumentSchema.safeParse(d);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
};

test('applying a template sets style, accent, mode and cover and nothing else', () => {
  for (const id of STUDIO_TEMPLATE_IDS) {
    const before = doc();
    const frozen = structuredClone(before);
    const { doc: after, dropped } = applyTemplate(before, id);
    const t = STUDIO_TEMPLATES[id];
    assert.equal(after.style, t.style, id);
    assert.equal(after.accent, t.accent, id);
    assert.equal(after.mode, t.mode, id);
    assert.equal(after.cover, 'yours', id);
    assert.equal(after.template, id);
    assert.equal(after.tipLabel, null);
    assert.equal(dropped, 0);
    // Blocks, their ids and their order are exactly as they were.
    assert.deepEqual(after.blocks, BLOCKS);
    // No label is stored on a page that already has links (§9.2), and the input is untouched.
    assert.equal('linkLabels' in after, false);
    assert.deepEqual(before, frozen);
    assert.deepEqual(Object.keys(after).sort(), [
      'accent',
      'blocks',
      'cover',
      'mode',
      'style',
      'template',
      'tipLabel',
      'v',
    ]);
    valid(after);
  }
});

test('changing template drops out-of-list labels and counts them', () => {
  // Musician with three labels: two only Musician offers, one Creator also offers.
  const musician = {
    ...applyTemplate(doc(), 'musician').doc,
    tipLabel: 'support-my-music',
    linkLabels: [
      label(SPOTIFY, 'listen-spotify'),
      label(INSTAGRAM, 'follow-instagram'),
      label(YOUTUBE, 'stream-new-song'),
    ],
  };
  valid(musician);
  const { doc: creator, dropped } = applyTemplate(musician, 'creator');
  assert.equal(dropped, 2);
  assert.equal(
    TEMPLATE_UI.dropped(dropped),
    "2 link labels go back to the site's own words.",
  );
  assert.equal(
    TEMPLATE_UI.dropped(1),
    "1 link label goes back to the site's own words.",
  );
  assert.deepEqual(creator.linkLabels, [label(INSTAGRAM, 'follow-instagram')]);
  assert.equal(creator.template, 'creator');
  assert.equal(creator.tipLabel, null);
  assert.deepEqual(creator.blocks, BLOCKS);
  valid(creator);

  // When none is left, the field goes.
  const { doc: seller, dropped: all } = applyTemplate(
    { ...musician, linkLabels: [label(SPOTIFY, 'listen-spotify')] },
    'seller',
  );
  assert.equal(all, 1);
  assert.equal('linkLabels' in seller, false);
  valid(seller);
});

test('No template clears the three fields and keeps style, accent and mode', () => {
  const musician = {
    ...applyTemplate(doc(), 'musician').doc,
    accent: 'lagoon',
    mode: 'light',
    tipLabel: 'show-some-love',
    linkLabels: [label(SPOTIFY, 'listen-spotify')],
  };
  const cleared = clearTemplate(musician);
  assert.deepEqual(cleared, {
    v: 2,
    style: 'creator',
    accent: 'lagoon',
    mode: 'light',
    cover: 'yours',
    blocks: BLOCKS,
  });
  valid(cleared);
});

test('the default tip label is stored as null', () => {
  const musician = applyTemplate(doc(), 'musician').doc;
  const chosen = withTipLabel(musician, 'show-some-love');
  assert.equal(chosen.tipLabel, 'show-some-love');
  // The template's first wording is its default, so choosing it stores null.
  assert.equal(withTipLabel(chosen, 'tip-the-artist').tipLabel, null);
  valid(chosen);
});

test("a link label is stored by link key, replaced, and removed with the site's own words", () => {
  const musician = applyTemplate(doc(), 'musician').doc;
  // A trailing slash is the same link.
  const one = withLinkLabel(musician, `${SPOTIFY.url}/`, 'listen-spotify');
  assert.deepEqual(one.linkLabels, [label(SPOTIFY, 'listen-spotify')]);
  const two = withLinkLabel(one, SPOTIFY.url, 'stream-new-song');
  assert.deepEqual(two.linkLabels, [label(SPOTIFY, 'stream-new-song')]);
  const own = withLinkLabel(two, SPOTIFY.url, null);
  assert.equal('linkLabels' in own, false);
  valid(two);
  valid(own);
});

test('link row options are "The site\'s own words" plus the labels that fit that site', () => {
  const musician = applyTemplate(doc(), 'musician').doc;
  const [row] = linkRowChoices(musician, [SPOTIFY]);
  assert.equal(row.url, SPOTIFY.url);
  assert.equal(row.platform, 'spotify');
  assert.equal(row.selectName, 'Words for your Spotify link');
  // Ruling P-8: own words, then labelOptions order.
  assert.deepEqual(row.options, [
    { value: null, text: "The site's own words" },
    { value: 'stream-new-song', text: 'Stream my new song' },
    { value: 'listen-spotify', text: 'Listen on Spotify' },
  ]);
  assert.equal(row.chosen, null);
  // The one-tap suggestion is the label made for this site (§9.2: "Use 'Listen on Spotify'").
  assert.equal(row.suggestion, 'listen-spotify');
  assert.equal(TEMPLATE_UI.use('Listen on Spotify'), "Use 'Listen on Spotify'");

  // Once chosen, no suggestion.
  const chosen = withLinkLabel(musician, SPOTIFY.url, 'stream-new-song');
  const [picked] = linkRowChoices(chosen, [SPOTIFY]);
  assert.equal(picked.chosen, 'stream-new-song');
  assert.equal(picked.suggestion, null);

  // Page order: the featured link first, then the saved order. A link no label fits has no row.
  const onlyfans = { platform: 'onlyfans', url: 'https://onlyfans.com/kemi' };
  const rows = linkRowChoices(musician, [
    INSTAGRAM,
    onlyfans,
    { ...YOUTUBE, featured: true },
    SPOTIFY,
  ]);
  assert.deepEqual(
    rows.map((r) => r.platform),
    ['youtube', 'instagram', 'spotify'],
  );
  // No template: no rows.
  assert.deepEqual(linkRowChoices(doc(), [SPOTIFY]), []);
});

test('suggested rows without a link are listed, and vanish once the link exists', () => {
  const musician = applyTemplate(doc(), 'musician').doc;
  assert.deepEqual(suggestedEmptyRows(musician, []), [
    'stream-new-song',
    'listen-spotify',
    'listen-audiomack',
    'follow-instagram',
  ]);
  assert.equal(
    TEMPLATE_UI.addYourLink('Listen on Spotify'),
    'Listen on Spotify: add your link',
  );
  // A Spotify link takes "Listen on Spotify" as its suggestion, so that empty row goes.
  assert.deepEqual(suggestedEmptyRows(musician, [SPOTIFY]), [
    'stream-new-song',
    'listen-audiomack',
    'follow-instagram',
  ]);
  // A link labelled with a suggested row's words fills that row.
  const labelled = withLinkLabel(musician, SPOTIFY.url, 'stream-new-song');
  assert.deepEqual(suggestedEmptyRows(labelled, [SPOTIFY]), [
    'listen-spotify',
    'listen-audiomack',
    'follow-instagram',
  ]);
  assert.deepEqual(
    suggestedEmptyRows(labelled, [SPOTIFY, SPOTIFY_NEW, INSTAGRAM]),
    ['listen-audiomack'],
  );
  // No template: none.
  assert.deepEqual(suggestedEmptyRows(doc(), []), []);
});

test('the stale notice shows only when the same site still has an unlabelled link', () => {
  const musician = withLinkLabel(
    applyTemplate(doc(), 'musician').doc,
    SPOTIFY.url,
    'listen-spotify',
  );
  // The link is still there: nothing stale.
  assert.deepEqual(staleLabelNotices(musician, [SPOTIFY]), []);
  // Its URL changed in Settings: the same site has an unlabelled link.
  assert.deepEqual(staleLabelNotices(musician, [SPOTIFY_NEW]), [
    'Your link to Spotify changed. Choose its label again.',
  ]);
  // Removed, with no other Spotify link: dropped silently.
  assert.deepEqual(staleLabelNotices(musician, [INSTAGRAM]), []);
  assert.deepEqual(staleLabelNotices(musician, []), []);
  // The other Spotify link already has its own label: nothing to choose again.
  const relabelled = withLinkLabel(
    { ...musician, linkLabels: [label(SPOTIFY, 'listen-spotify')] },
    SPOTIFY_NEW.url,
    'stream-new-song',
  );
  assert.deepEqual(staleLabelNotices(relabelled, [SPOTIFY_NEW]), []);
});

test('stale entries go on the next Pro save', () => {
  const musician = {
    ...applyTemplate(doc(), 'musician').doc,
    linkLabels: [
      label(SPOTIFY, 'listen-spotify'),
      label(INSTAGRAM, 'follow-instagram'),
    ],
  };
  const kept = withoutStaleLabels(musician, [SPOTIFY_NEW, INSTAGRAM]);
  assert.deepEqual(kept.linkLabels, [label(INSTAGRAM, 'follow-instagram')]);
  // Nothing stale: the same draft, so no save and no undo step.
  assert.equal(withoutStaleLabels(kept, [INSTAGRAM]), kept);
  // All stale: the field goes.
  assert.equal('linkLabels' in withoutStaleLabels(musician, []), false);
});

test('TEMPLATE_UI holds the decided words', () => {
  assert.equal(TEMPLATE_UI.heading, 'Start from a template');
  assert.equal(TEMPLATE_UI.none, 'No template');
  assert.equal(
    TEMPLATE_UI.keeps,
    'Your photo, bio, links and blocks stay as they are.',
  );
  assert.equal(TEMPLATE_UI.tipHeading, 'Tip button wording');
  assert.equal(TEMPLATE_UI.rowsHeading, 'Link rows');
  assert.equal(TEMPLATE_UI.ownWords, "The site's own words");
  assert.equal(TEMPLATE_UI.addLink, 'Add link');
  assert.equal(TEMPLATE_UI.applied('Musician'), 'Musician applied. Undo');
  // The status line draws its two parts apart (review T8-M1); together they are the line.
  assert.equal(TEMPLATE_UI.appliedSaid('Musician'), 'Musician applied.');
  assert.equal(TEMPLATE_UI.undo, 'Undo');
  assert.equal(
    TEMPLATE_UI.hidden('Musician', 'Creator'),
    'Your Musician wording shows when you use Creator.',
  );
  assert.equal(
    TEMPLATE_UI.selectName('Spotify'),
    'Words for your Spotify link',
  );
  assert.equal(
    TEMPLATE_UI.changed('Spotify'),
    'Your link to Spotify changed. Choose its label again.',
  );
  assert.equal(TEMPLATE_UI.starter('Musician'), 'Add the Musician blocks');
  assert.equal(
    TEMPLATE_UI.confirmTitle('Musician'),
    'Use the Musician template?',
  );
  assert.equal(TEMPLATE_UI.confirmYes, 'Use template');
  assert.equal(TEMPLATE_UI.confirmNo, 'Not now');
});

// Final review I-1 (ruling T4-d): each Tip wording option reads as the page's Tip draws it at the
// example ₦2,000. Creator shows the chosen line (line 2 and the amount sit under it); Professional
// shows "label · amount" only when it fits the pill, else the label alone.
test('each Tip wording option reads as the page draws the Tip at ₦2,000', () => {
  const texts = (id) =>
    tipChoices(doc({ style: STUDIO_TEMPLATES[id].style, template: id })).map(
      (choice) => choice.text,
    );
  assert.deepEqual(texts('musician'), [
    'Tip the artist',
    'Support my music',
    'Support my work',
    'Show some love',
  ]);
  assert.deepEqual(texts('seller'), [
    'Support our brand',
    'Send a ₦2,000 tip',
    'Say thank you · ₦2,000',
  ]);
  assert.deepEqual(texts('creative'), [
    'Support my art',
    'Send a ₦2,000 tip',
    'Appreciate my work',
  ]);
  assert.deepEqual(texts('consultant'), [
    'Send a ₦2,000 tip',
    'Say thank you · ₦2,000',
    'Appreciate my work',
  ]);
  // Every template's options are the skin's own words, the ones the public form draws.
  for (const id of STUDIO_TEMPLATE_IDS) {
    const { style, tipLabels } = STUDIO_TEMPLATES[id];
    const drawn = tipLabels.map((value) => {
      const skin = skinTipLabel(style, 200000, tipWords(value));
      return skin.lines ? skin.lines[0] : skin.text;
    });
    assert.deepEqual(texts(id), drawn, id);
  }
});

// Final review M-3: the changed-link notice asks the person to choose a label again, so it shows
// only where they can: on Pro, with the template on its own style (where the pickers show).
test('the changed-link notice shows only when the label pickers do', () => {
  const musician = withLinkLabel(
    applyTemplate(doc(), 'musician').doc,
    SPOTIFY.url,
    'listen-spotify',
  );
  assert.equal(
    openingNotice(musician, [SPOTIFY_NEW], 'pro'),
    'Your link to Spotify changed. Choose its label again.',
  );
  // Free (a lapsed page): no picker, so nothing to ask.
  assert.equal(openingNotice(musician, [SPOTIFY_NEW], 'free'), null);
  // Pro, with the template hidden by a style switch: no picker there either.
  assert.equal(
    openingNotice({ ...musician, style: 'clear' }, [SPOTIFY_NEW], 'pro'),
    null,
  );
  // Nothing changed: nothing to say.
  assert.equal(openingNotice(musician, [SPOTIFY], 'pro'), null);
});
