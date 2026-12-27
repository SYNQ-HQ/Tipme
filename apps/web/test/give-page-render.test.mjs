import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';

register('./tsx-alias-loader.mjs', import.meta.url);
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { GivePage, GiveNotFound, GiveDidNotLoad } =
  await import('../src/components/pub/give-page.tsx');

// The redesigned giving page's screens a browser test can't bring about by itself: the live payments
// hold and TipMe out of reach are the whole server's (batch 11, approved 27 Dec 2026).

const page = (over = {}, organisation = {}) => ({
  organisation: {
    slug: 'bright-steps',
    name: 'Bright Steps',
    verified: true,
    takingGifts: true,
    logoPath: null,
    coverPath: null,
    look: { style: 'classic', accent: null },
    ...organisation,
  },
  branch: null,
  branches: null,
  category: null,
  categories: [{ slug: 'offering', name: 'Offering', icon: 'gift' }],
  askName: false,
  asksPurpose: false,
  quickPicksMinor: ['200000', '500000', '1000000'],
  minMinor: '200000',
  maxMinor: null,
  canonicalPath: '/give/bright-steps',
  ...over,
});
const words = (element) =>
  renderToStaticMarkup(element)
    .replace(/<style>.*?<\/style>/gs, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
const give = (over, organisation) =>
  createElement(GivePage, {
    page: page(over, organisation),
    logoSrc: null,
    coverSrc: null,
    qr: false,
  });

test('payments on hold: who it is and that it opens soon, blaming nobody', () => {
  const said = words(give({}, { takingGifts: false, paymentsHeld: true }));
  assert.match(said, /Bright Steps/);
  assert.match(said, /Paying online opens here soon/);
  assert.doesNotMatch(said, /isn’t taking gifts/);
  assert.doesNotMatch(said, /How much would you like to give/);
});

test('not taking gifts: one message whatever the reason, and nothing to pay with', () => {
  const said = words(give({}, { takingGifts: false, verified: false }));
  assert.match(said, /Bright Steps isn’t taking gifts yet/);
  assert.doesNotMatch(said, /Verified|How much/);
});

test('nothing to give towards says so', () => {
  const said = words(give({ categories: [] }));
  assert.match(said, /Nothing to give towards yet/);
  assert.doesNotMatch(said, /How much/);
});

test('out of reach: nothing was taken, and the way back is this page, without scripts', () => {
  const html = renderToStaticMarkup(
    createElement(GiveDidNotLoad, { href: '/give/bright-steps?src=qr' }),
  );
  assert.match(
    html,
    /<a[^>]*href="\/give\/bright-steps\?src=qr"[^>]*>Try again/,
  );
  assert.match(html, /no money was taken/);
});

test('no organisation there: the link to check, and the way home', () => {
  assert.match(
    words(createElement(GiveNotFound)),
    /We can’t find that organisation Check the link/,
  );
});

test('Verified shows only for an organisation TipMe has verified', () => {
  assert.match(words(give()), /Verified/);
  assert.doesNotMatch(words(give({}, { verified: false })), /Verified/);
});
