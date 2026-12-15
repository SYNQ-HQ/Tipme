import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  POSTER_CARD_SIZE,
  drawPosterCard,
  posterCardLabel,
  monthPosterCard,
  recapTotalShown,
  weekPosterCard,
} from '../src/lib/poster-share-card.ts';

// The poster Reports' share card (every-screen.html shareCardHtml, SCREENS.md "Share card"): a 4:5
// poster, purple for the week and black for the month, with the tipme wordmark, "My week on TipMe",
// the amount (or left out), the tip count and a heart sticker. Owner, 13 Dec. The type is the
// reference's default landing type (html.ltype): the amount flat at weight 600, not extruded.

const REPORT = {
  week: '2026-W49',
  totalNetMinor: '11441200',
  changePct: 10,
  tipCount: 11,
  notesCount: 8,
  bestDay: { date: '2026-12-04', netMinor: '4593000' },
  topSupporterLabel: 'Amaka Private',
  moments: [{ key: 'milestone.10', title: '10 tips!' }],
};
const RECAP = {
  month: '2026-11',
  tipCount: 34,
  totalNetMinor: '27106750',
  averageMinor: '821900',
  previousNetMinor: '23537100',
  bestWeek: { from: '2026-11-16', to: '2026-11-22', tips: 9 },
  bestDay: { weekday: 4, tips: 12 },
  notes: 1,
};
const OWNER = { displayName: 'Tobi Adeyemi', handle: 'tobi' };

test('the week card carries the reference’s fields only, never a supporter', () => {
  const card = weekPosterCard(REPORT, OWNER, { showTotal: true });
  assert.deepEqual(card, {
    kind: 'week',
    title: 'My week on TipMe',
    amount: { minus: '', digits: '114,412' },
    counts: '11 tips · 8 notes',
    handle: 'tobi',
  });
  assert.equal(JSON.stringify(card).includes('Amaka'), false);
});

test('the month card is titled with the month and counts one note as a note', () => {
  const card = monthPosterCard(RECAP, OWNER, { showTotal: true });
  assert.deepEqual(card, {
    kind: 'month',
    title: 'My November on TipMe',
    amount: { minus: '', digits: '271,067.50' },
    counts: '34 tips · 1 note',
    handle: 'tobi',
  });
});

test('switched off, the card has no amount at all', () => {
  assert.equal(
    weekPosterCard(REPORT, OWNER, { showTotal: false }).amount,
    null,
  );
  const month = monthPosterCard(RECAP, OWNER, { showTotal: false });
  assert.equal(month.amount, null);
  assert.equal(JSON.stringify(month).includes('271'), false);
});

test('the recap card shows the total unless this browser switched it off; today’s recap keeps it off unless switched on', () => {
  // The poster month (owner, 13 Dec): on by default.
  assert.equal(recapTotalShown(null, { poster: true }), true);
  assert.equal(recapTotalShown('1', { poster: true }), true);
  assert.equal(recapTotalShown('0', { poster: true }), false);
  // Today's monthly recap (5 Nov): off unless switched on. Unchanged.
  assert.equal(recapTotalShown(null, { poster: false }), false);
  assert.equal(recapTotalShown('1', { poster: false }), true);
  assert.equal(recapTotalShown('0', { poster: false }), false);
});

/** A 2D context that records what is drawn. */
function fakeCanvas(letter = 10) {
  const calls = [];
  const ctx = new Proxy(
    { calls, measureText: (text) => ({ width: text.length * letter }) },
    {
      get(target, key) {
        if (key in target) return target[key];
        if (key === 'createLinearGradient')
          return () => ({ addColorStop: () => undefined });
        return (...args) => calls.push([key, ...args]);
      },
      set(target, key, value) {
        calls.push([`=${String(key)}`, value]);
        target[`_${String(key)}`] = value;
        return true;
      },
    },
  );
  return { width: 0, height: 0, getContext: () => ctx, ctx, calls };
}
globalThis.Path2D ??= class {
  constructor(d) {
    this.d = d;
  }
};

const texts = (calls) =>
  calls.filter(([key]) => key === 'fillText').map(([, text]) => text);

test('the drawn card is 4:5 (1080 × 1350 by default)', () => {
  assert.deepEqual(POSTER_CARD_SIZE, { width: 1080, height: 1350 });
  const canvas = fakeCanvas();
  drawPosterCard(canvas, weekPosterCard(REPORT, OWNER, { showTotal: true }), {
    font: 'Manrope',
    host: 'usetipme.xyz',
    handleSuffix: '',
  });
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1350);
  const small = fakeCanvas();
  drawPosterCard(small, monthPosterCard(RECAP, OWNER, { showTotal: true }), {
    font: 'Manrope',
    host: 'usetipme.xyz',
    handleSuffix: '',
    width: 540,
  });
  assert.equal(small.width, 540);
  assert.equal(small.height, 675);
});

test('the week card draws the wordmark, the title, the flat amount, the counts, the link and a heart', () => {
  const canvas = fakeCanvas();
  drawPosterCard(canvas, weekPosterCard(REPORT, OWNER, { showTotal: true }), {
    font: 'Manrope',
    host: 'usetipme.xyz',
    handleSuffix: ' · test mode',
  });
  const drawn = texts(canvas.calls);
  assert.ok(drawn.includes('tip'));
  assert.ok(drawn.includes('me'));
  assert.ok(drawn.includes('My week on TipMe'));
  assert.ok(drawn.includes('₦'));
  // The digits are drawn once, flat (ltype: weight 600, no extrusion).
  assert.equal(drawn.filter((text) => text === '114,412').length, 1);
  const fonts = canvas.calls
    .filter(([key]) => key === '=font')
    .map(([, value]) => value);
  assert.ok(fonts.some((font) => /^600 /.test(font)));
  assert.equal(
    fonts.some((font) => /^800 \d/.test(font) && !/^800 79\.2px/.test(font)),
    false,
    'only the wordmark is 800',
  );
  assert.ok(drawn.includes('11 tips · 8 notes'));
  assert.ok(drawn.includes('usetipme.xyz/@tobi · test mode'));
  // Purple paper and "me" in black.
  const fills = canvas.calls
    .filter(([key]) => key === '=fillStyle')
    .map(([, value]) => String(value).toLowerCase());
  assert.equal(fills[0], '#7a32f9');
  assert.ok(fills.includes('#0b0b0b'));
  // The heart sticker is the landing's heart path.
  const heart = canvas.calls.find(
    ([key, path]) => key === 'fill' && path && typeof path.d === 'string',
  );
  assert.ok(heart, 'a heart is filled');
  assert.match(heart[1].d, /^M16 29C6 21/);
  // Never a supporter, never the private line.
  assert.equal(
    drawn.some((text) => /Amaka|frequent/i.test(text)),
    false,
  );
});

test('the month card is black with a lilac "me"; hidden, no amount is drawn', () => {
  const canvas = fakeCanvas();
  drawPosterCard(canvas, monthPosterCard(RECAP, OWNER, { showTotal: false }), {
    font: 'Manrope',
    host: 'usetipme.xyz',
    handleSuffix: '',
  });
  const fills = canvas.calls
    .filter(([key]) => key === '=fillStyle')
    .map(([, value]) => String(value).toLowerCase());
  assert.equal(fills[0], '#0b0b0b');
  assert.ok(fills.includes('#b58cff'));
  const drawn = texts(canvas.calls);
  assert.ok(drawn.includes('My November on TipMe'));
  assert.equal(drawn.includes('₦'), false);
  assert.equal(
    drawn.some((text) => /\d{3}/.test(text) && !/tips|@/.test(text)),
    false,
  );
});

test('a long title wraps inside the card', () => {
  const canvas = fakeCanvas();
  drawPosterCard(
    canvas,
    monthPosterCard({ ...RECAP, month: '2026-09' }, OWNER, {
      showTotal: true,
    }),
    { font: 'Manrope', host: 'usetipme.xyz', handleSuffix: '' },
  );
  const drawn = texts(canvas.calls);
  // The fake measures 10 a letter: 210 fits the 921.6 text width on one line. At 60 a letter the
  // title passes it and wraps word by word, as the reference's 26px title does in 256px.
  assert.ok(drawn.includes('My September on TipMe'));
  const narrow = fakeCanvas(60);
  drawPosterCard(
    narrow,
    monthPosterCard({ ...RECAP, month: '2026-09' }, OWNER, {
      showTotal: false,
    }),
    { font: 'Manrope', host: 'usetipme.xyz', handleSuffix: '' },
  );
  const lines = texts(narrow.calls);
  assert.ok(lines.includes('My September on'));
  assert.ok(lines.includes('TipMe'));
});

test('the preview’s label says what is on the card', () => {
  assert.equal(
    posterCardLabel(weekPosterCard(REPORT, OWNER, { showTotal: true })),
    'Card: My week on TipMe, ₦114,412, 11 tips · 8 notes, @tobi',
  );
  assert.equal(
    posterCardLabel(monthPosterCard(RECAP, OWNER, { showTotal: false })),
    'Card: My November on TipMe, 34 tips · 1 note, @tobi',
  );
});
