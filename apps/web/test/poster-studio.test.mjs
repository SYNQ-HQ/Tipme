import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COVER_ANIMATIONS,
  STUDIO_ACCENTS,
  STUDIO_ACCENT_IDS,
  coverDesignChoiceSchema,
  STUDIO_STYLE_IDS,
  contrastRatio,
  pickPhotoAccent,
} from '@tipme/contracts';
import {
  DISCARD_KEEPS,
  LIVE_LINE,
  UNDO_COVERS,
  STUDIO_PATH,
  accentInk,
  coverSwatches,
  coverSwatchesFrom,
  coverThumbs,
  REFERENCE_COVERS,
  coverPickBody,
  coverPicks,
  pageColourChoices,
  posterScreen,
  selectedCoverKey,
  headSentence,
  inPlaceText,
  presetEdit,
  profileEdit,
  savedWords,
  startIndex,
  studioChip,
  thanksBody,
  thanksLocked,
} from '../src/lib/poster-studio.ts';

// The poster Page Studio (reference every-screen.html #/studio) behind the dashboard_poster switch:
// its decisions as pure functions. Saves go to today's endpoints with today's rules.

test('the studio path is the one route the poster serves', () => {
  assert.equal(STUDIO_PATH, '/dashboard/studio');
});

test('the chip reads "Page Studio" on every plan: the Studio is free today (review M1)', () => {
  assert.equal(studioChip(), 'Page Studio');
});

test('the head never tells Free to tap amounts it cannot change (review M2)', () => {
  assert.deepEqual(headSentence('pro'), {
    lead: 'Tap your ',
    em: 'name, bio or amounts',
    tail: ' on the phone and type. It changes as you go.',
  });
  for (const plan of ['free', undefined]) {
    const s = headSentence(plan);
    assert.equal(s.em, 'name or bio');
    assert.doesNotMatch(`${s.lead}${s.em}${s.tail}`, /amount/);
  }
});

test('what goes live at once is said on screen and in every toast (review I4)', () => {
  assert.equal(
    LIVE_LINE,
    'Name, bio, amounts and your thank-you go live as soon as you save them.',
  );
  assert.equal(savedWords('displayName'), 'Name saved · live now');
  assert.equal(savedWords('role'), 'What you do saved · live now');
  assert.equal(savedWords('bio'), 'Bio saved · live now');
  assert.equal(savedWords('amount'), 'Amount saved · live now');
  assert.equal(savedWords('thanks'), 'Thank-you saved · live now');
  // Discard and Undo say they touch the draft only.
  assert.match(DISCARD_KEEPS, /style, cover and colour/);
  assert.match(DISCARD_KEEPS, /name, bio, amounts and thank-you/);
  assert.match(UNDO_COVERS, /style, cover and colour/);
});

test('text typed on the phone: spaces collapse, ends trim, at most max characters', () => {
  assert.equal(inPlaceText('  Ada \n  Obi  ', 60), 'Ada Obi');
  assert.equal(inPlaceText('a'.repeat(70), 60), 'a'.repeat(60));
  // Code points, so an emoji is never cut in half.
  assert.equal(inPlaceText('😀😀😀', 2), '😀😀');
});

const profile = { displayName: 'Ada Obi', role: 'Barber', bio: 'Hi.' };

test('name: a new name is saved; an empty or unchanged one keeps the last', () => {
  assert.deepEqual(profileEdit('displayName', 'Ada O.', profile), {
    displayName: 'Ada O.',
  });
  assert.equal(profileEdit('displayName', '   ', profile), null);
  assert.equal(profileEdit('displayName', ' Ada  Obi ', profile), null);
  assert.deepEqual(profileEdit('displayName', 'x'.repeat(80), profile), {
    displayName: 'x'.repeat(60),
  });
});

test('a bio keeps its line breaks, and leaving it unchanged saves nothing (review I2)', () => {
  const bio = 'Line one.\nLine two.\n\nLine four.';
  assert.equal(profileEdit('bio', bio, { ...profile, bio }), null);
  // Trailing spaces on a line and runs of blank lines tidy; the breaks stay.
  assert.deepEqual(
    profileEdit('bio', 'Line one.  \n\n\n\nLine two. ', profile),
    { bio: 'Line one.\n\nLine two.' },
  );
  // A one-line field still makes one line.
  assert.deepEqual(profileEdit('role', 'DJ\nand MC', profile), {
    role: 'DJ and MC',
  });
});

test('what you do and bio: emptied clears them (null), unchanged saves nothing', () => {
  assert.deepEqual(profileEdit('role', '', profile), { role: null });
  assert.deepEqual(profileEdit('role', 'DJ', profile), { role: 'DJ' });
  assert.equal(profileEdit('role', 'Barber', profile), null);
  assert.deepEqual(profileEdit('bio', 'b'.repeat(300), profile), {
    bio: 'b'.repeat(280),
  });
  assert.equal(profileEdit('bio', '', { ...profile, bio: null }), null);
});

const amounts = {
  presetsMinor: ['200000', '500000', '1000000'],
  minMinor: '200000',
};

test('an amount typed on the phone is saved with the others and the same minimum', () => {
  const edit = presetEdit('7,500', 1, amounts);
  assert.deepEqual(edit, {
    kind: 'save',
    raised: false,
    body: { presetsMinor: ['200000', '750000', '1000000'], minMinor: '200000' },
  });
});

test('an amount under the smallest tip is raised to it, and says so', () => {
  const edit = presetEdit('1000', 2, amounts);
  assert.equal(edit.kind, 'save');
  assert.equal(edit.raised, true);
  assert.deepEqual(edit.body.presetsMinor, ['200000', '500000', '200000']);
});

test('nothing typed, not a number, or the same amount: nothing is saved', () => {
  assert.deepEqual(presetEdit('', 0, amounts), { kind: 'keep', raised: false });
  assert.deepEqual(presetEdit('abc', 0, amounts), {
    kind: 'keep',
    raised: false,
  });
  assert.deepEqual(presetEdit('5,000', 1, amounts), {
    kind: 'keep',
    raised: false,
  });
  // Raised to what is already there: nothing to save, but it still says the smallest tip.
  assert.deepEqual(presetEdit('500', 0, amounts), {
    kind: 'keep',
    raised: true,
  });
});

test('amounts are compared as whole kobo with BigInt, never floats (review M4)', () => {
  const big = { presetsMinor: ['99999900'], minMinor: '200000' };
  assert.deepEqual(presetEdit('999,999', 0, big), {
    kind: 'keep',
    raised: false,
  });
  assert.deepEqual(presetEdit('999,998', 0, big).body.presetsMinor, [
    '99999800',
  ]);
});

test('a chosen start stays while it is still offered, and is cleared when it is not', () => {
  const chosen = { ...amounts, startMinor: '500000' };
  assert.equal(presetEdit('3000', 0, chosen).body.startMinor, '500000');
  assert.equal(presetEdit('3000', 1, chosen).body.startMinor, null);
  // Never chosen: left out, so the server keeps none.
  assert.equal('startMinor' in presetEdit('3000', 0, amounts).body, false);
});

test('the highlighted amount is the page’s start: the chosen one, else ₦2,000 or the closest', () => {
  assert.equal(startIndex(amounts), 0);
  assert.equal(startIndex({ ...amounts, startMinor: '1000000' }), 2);
  assert.equal(
    startIndex({ presetsMinor: ['300000', '900000'], minMinor: '200000' }),
    0,
  );
  assert.equal(startIndex({ presetsMinor: [], minMinor: '200000' }), -1);
});

test('thank-you: Free saves the line only; Pro saves the card style and signature too', () => {
  assert.deepEqual(thanksBody('free', ' Thank you ', 'violet', true), {
    line: 'Thank you',
  });
  assert.deepEqual(thanksBody('pro', 'Thanks', 'night', false), {
    line: 'Thanks',
    style: 'night',
    signed: false,
  });
  assert.deepEqual(thanksBody('free', '   ', 'paper', false), { line: null });
});

test('thank-you card styles: only Paper is free; Violet and Night are Pro', () => {
  assert.equal(thanksLocked('free', 'paper'), false);
  assert.equal(thanksLocked('free', 'violet'), true);
  assert.equal(thanksLocked('free', 'night'), true);
  assert.equal(thanksLocked('pro', 'night'), false);
});

test('cover thumbnails: the style’s own cover types, in its order, with today’s names', () => {
  assert.deepEqual(
    coverThumbs('classic').map((c) => c.value),
    ['yours', 'gradient', 'plain'],
  );
  assert.deepEqual(
    coverThumbs('signboard').map((c) => c.value),
    ['yours', 'plain'],
  );
  for (const c of coverThumbs('classic')) assert.ok(c.label.length > 0);
});

const ON_WHITE = '#ffffff';

test('page colours carry their own label and text colours, so contrast holds for every accent (review I3)', () => {
  const photo = pickPhotoAccent(['#ffd400', '#2a7ae2', '#e0457b']);
  assert.ok(!('failed' in photo), 'a usable photo accent for the test');
  for (const style of STUDIO_STYLE_IDS)
    for (const accent of [...STUDIO_ACCENT_IDS, null]) {
      const ink = accentInk(style, accent, accent === 'photo' ? photo : null);
      assert.ok(
        contrastRatio(ink.label, ink.fill) >= 4.5,
        `${style}/${accent}: label on fill`,
      );
      assert.ok(
        contrastRatio(ink.text, ON_WHITE) >= 4.5,
        `${style}/${accent}: text on white`,
      );
    }
  // Amber's fill is light: its label is dark, never white.
  assert.equal(
    accentInk('clear', 'amber', null).label,
    STUDIO_ACCENTS.amber.light.label,
  );
  assert.ok(contrastRatio('#ffffff', STUDIO_ACCENTS.amber.light.fill) < 4.5);
});

test('Gradient and Plain thumbnails come from the style’s own cover tokens (review M8)', () => {
  for (const style of STUDIO_STYLE_IDS.filter((id) => id !== 'classic')) {
    const sw = coverSwatches(style, 'blue', null);
    assert.match(sw.plain, /^#[0-9a-f]{6}$/i, `${style} plain`);
    // Only styles whose tokens carry the cover's two stops have them; the rest stay null and the
    // thumbnail keeps its sample look (listed in the report).
    if (sw.gradient !== null)
      assert.match(
        sw.gradient,
        /^linear-gradient\(135deg, #[0-9a-f]{6}, #[0-9a-f]{6}\)$/i,
        `${style} gradient`,
      );
  }
  for (const style of ['clear', 'tiles'])
    assert.ok(coverSwatches(style, 'blue', null).gradient, style);
  // The accent moves the gradient.
  assert.notEqual(
    coverSwatches('clear', 'blue', null).gradient,
    coverSwatches('clear', 'coral', null).gradient,
  );
  // Classic's tokens are passed in (classic-tokens.ts): the same reading of coverFrom, coverTo, bg.
  assert.deepEqual(
    coverSwatchesFrom({
      coverFrom: '#eeeeff',
      coverTo: '#5500cc',
      bg: '#faf9f6',
    }),
    {
      gradient: 'linear-gradient(135deg, #eeeeff, #5500cc)',
      plain: '#faf9f6',
    },
  );
  assert.equal(coverSwatchesFrom({ bg: '#ffffff' }).gradient, null);
});

// Owner, 13 Dec: a real phone. The page is drawn at the screen's own size (no scale, so its text
// stays sharp) in a phone's shape, 9:19.5, as wide as the reference's .ph allows (350 less its
// 12px bezel on each side), and narrower only where the column is.
test('the phone screen is a real phone: 9:19.5, at most 326 wide, whole pixels, never scaled', () => {
  assert.deepEqual(posterScreen(1000), { w: 326, h: 706 });
  assert.deepEqual(posterScreen(326), { w: 326, h: 706 });
  const narrow = posterScreen(300.6);
  assert.deepEqual(narrow, { w: 300, h: 650 });
  for (const room of [240, 280, 311.4, 326, 500]) {
    const { w, h } = posterScreen(room);
    assert.ok(Number.isInteger(w) && Number.isInteger(h));
    assert.ok(Math.abs(h / w - 19.5 / 9) < 0.01, `${w}×${h}`);
  }
  // Never smaller than a small phone's page.
  assert.equal(posterScreen(100).w, 240);
});

// Owner, 13 Dec: the reference's five page colours beside today's accents.
test('page colours: the reference five first, then today’s eight, then From your photo', () => {
  const classic = pageColourChoices('classic', 'free', true);
  // Classic's own colour is TipMe purple: its swatch is the null one, not a second purple.
  assert.deepEqual(
    classic.slice(0, 5).map((c) => c.value),
    [null, 'black', 'pine', 'ember', 'magenta'],
  );
  assert.equal(classic[0].fill, '#7a32f9');
  const clear = pageColourChoices('clear', 'free', true);
  assert.deepEqual(
    clear.slice(0, 5).map((c) => c.value),
    ['purple', 'black', 'pine', 'ember', 'magenta'],
  );
  assert.deepEqual(
    clear.slice(5, 13).map((c) => c.value),
    ['ink', 'blue', 'lagoon', 'green', 'violet', 'rose', 'coral', 'amber'],
  );
  assert.equal(clear.at(-1).value, 'photo');
  // The five are free; only From your photo keeps its Pro lock.
  assert.ok(clear.slice(0, 13).every((c) => !c.disabled));
  assert.equal(clear.at(-1).disabled, true);
  assert.equal(pageColourChoices('clear', 'pro', true).at(-1).disabled, false);
});

// Owner, 13 Dec: the reference's eight sample covers and today's animated covers, beside Your
// cover, Gradient and Plain. Each is today's cover choice (PUT /v1/me/cover-design).
test('the reference covers are today’s designs, each a valid cover choice', () => {
  assert.deepEqual(
    REFERENCE_COVERS.map((c) => c.name),
    [
      'Night',
      'Rising hearts',
      'Indigo grid',
      'Danfo',
      'Harmattan',
      'Lagoon',
      'City lights',
      'Sunburst',
    ],
  );
  for (const pick of coverPicks('free')) {
    const body = coverPickBody(pick);
    assert.equal(
      coverDesignChoiceSchema.safeParse(body).success,
      true,
      `${pick.name}: ${JSON.stringify(body)}`,
    );
  }
  assert.deepEqual(coverPickBody(coverPicks('free')[0]), {
    design: 'dark',
    colour: null,
  });
  assert.deepEqual(coverPickBody(coverPicks('free')[1]), {
    design: 'rising',
    colour: 'rose',
  });
});

test('animated covers: Free plays its three, the other three are Pro, as in Settings', () => {
  const free = coverPicks('free').filter((p) => p.kind === 'animation');
  assert.deepEqual(
    free.map((p) => p.animation),
    COVER_ANIMATIONS.map((a) => a.id),
  );
  assert.deepEqual(
    free.filter((p) => p.locked).map((p) => p.animation),
    COVER_ANIMATIONS.filter((a) => a.pro).map((a) => a.id),
  );
  assert.ok(coverPicks('pro').every((p) => !p.locked));
  const rise = free.find((p) => p.animation === 'rise');
  assert.deepEqual(coverPickBody(rise), {
    design: null,
    colour: null,
    animation: 'rise',
  });
});

test('the cover shown chosen: the draft’s Gradient or Plain, else the saved design or animation, unless a photo covers it', () => {
  const choice = (c) => ({
    design: null,
    colour: null,
    animation: null,
    hasPhoto: false,
    ...c,
  });
  assert.equal(
    selectedCoverKey('plain', choice({ design: 'danfo' }), false),
    'plain',
  );
  assert.equal(
    selectedCoverKey('yours', choice({ design: 'danfo' }), false),
    'design:danfo',
  );
  assert.equal(
    selectedCoverKey(
      'yours',
      choice({ design: 'rising', colour: 'rose' }),
      false,
    ),
    'design:rising',
  );
  // Rising hearts in another colour isn't the reference's.
  assert.equal(
    selectedCoverKey(
      'yours',
      choice({ design: 'rising', colour: 'ocean' }),
      false,
    ),
    'yours',
  );
  assert.equal(
    selectedCoverKey('yours', choice({ animation: 'pulse' }), false),
    'animation:pulse',
  );
  // A photo beats any design: Your cover.
  assert.equal(
    selectedCoverKey('yours', choice({ design: 'danfo' }), true),
    'yours',
  );
  assert.equal(selectedCoverKey('yours', undefined, false), 'yours');
});
