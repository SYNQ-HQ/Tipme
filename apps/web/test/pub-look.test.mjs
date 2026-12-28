import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DESIGN_CHECK_VERSION,
  STUDIO_ACCENT_IDS,
  STUDIO_STYLE_IDS,
  studioTokens,
} from '@tipme/contracts';
import { giftLook, pubLook, pubTokens } from '../src/lib/pub-look.ts';
import { needsInter } from '../src/components/studio-styles/style-fonts.ts';
import { pageGuardProblems } from './shown-page.mjs';

// The redesigned payment page and receipt wear the creator's Page Studio style (owner, 25 Dec 2026),
// and stay lilac for a creator on Classic.

const API = 'https://api.tipme.example';
const profile = (design, extra = {}) => {
  const document = {
    v: 2,
    style: 'journal',
    accent: 'green',
    mode: 'auto',
    cover: 'yours',
    blocks: [],
    ...design,
  };
  return {
    handle: 'kemi',
    displayName: 'Kemi Bello',
    role: 'Singer',
    plan: 'pro',
    studio: {
      document,
      palette: studioTokens(document.style, document.accent),
      images: {},
      checkVersion: DESIGN_CHECK_VERSION,
    },
    ...extra,
  };
};

const luminance = (hex) => {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5]
    .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

test('every word and edge is readable, in every style, accent and mode', () => {
  const words = [
    ['ink', 'ground'],
    ['dim', 'ground'],
    ['card-ink', 'card'],
    ['quiet', 'card'],
    ['card-ink', 'soft'],
    ['quiet', 'soft'],
    ['paper-ink', 'paper'],
    ['paper-dim', 'paper'],
    ['go-ink', 'go'],
    ['bad', 'card'],
    ['card-ink', 'bad-ground'],
    ['card-ink', 'warn-ground'],
  ].map((pair) => [...pair, 4.5]);
  const edges = [
    ['edge', 'card'],
    ['focus', 'card'],
    ['bad', 'bad-ground'],
  ].map((pair) => [...pair, 3]);
  const wrong = [];
  for (const style of STUDIO_STYLE_IDS.filter((id) => id !== 'classic'))
    for (const accent of [null, ...STUDIO_ACCENT_IDS])
      for (const mode of ['light', 'dark']) {
        const t = pubTokens(studioTokens(style, accent), mode);
        for (const [ink, paper, least] of [...words, ...edges]) {
          const found = contrast(t[`--pub-${ink}`], t[`--pub-${paper}`]);
          if (found < least)
            wrong.push(
              `${style} ${accent} ${mode} ${ink} on ${paper}: ${found.toFixed(2)}`,
            );
        }
        // The road is light in both modes: its dots are black, and the heart never sinks into it.
        assert.ok(contrast('#0b0b0b', t['--pub-road']) >= 7, style);
        assert.ok(contrast('#7a32f9', t['--pub-road']) >= 3, style);
        // The Night thank-you card is written in white.
        assert.ok(contrast('#ffffff', t['--pub-night']) >= 4.5, style);
        assert.ok(contrast(t['--logo-ink'], t['--pub-ground']) >= 4.5, style);
      }
  assert.deepEqual(wrong, []);
});

test('lilac for no page, a moved or reset page, no design, and Classic whatever its choices', () => {
  assert.equal(pubLook(null, API), null);
  assert.equal(pubLook({ movedTo: 'ada' }, API), null);
  assert.equal(pubLook({ notSetUp: true }, API), null);
  assert.equal(pubLook(profile({}, { studio: undefined }), API), null);
  assert.equal(pubLook(profile({ style: 'classic', accent: null }), API), null);
  assert.equal(
    pubLook(profile({ style: 'classic', accent: 'green', mode: 'dark' }), API),
    null,
  );
  // A Pro style on a Free page is shown as Classic (studioFor).
  assert.equal(
    pubLook(profile({ style: 'stage' }, { plan: 'free' }), API),
    null,
  );
});

test('a style brings its colours and faces, to these two pages only', () => {
  const { style, css, preload } = pubLook(profile(), API);
  assert.equal(style, 'journal');
  assert.match(preload, /^\/fonts\//);
  assert.match(css, /@font-face\{font-family:'Studio /);
  assert.match(
    css,
    /--pub-display:'Studio [^;]+;--pub-display-weight:\d+;--pub-font:'Studio Inter'/,
  );
  // Next keeps the page just left: a style never reaches another page's .pub, nor one kept hidden.
  const heads = css
    .replace(/@font-face\{[^}]*\}/g, '')
    .split('{')
    .slice(0, -1)
    .map((part) => part.split(/[;}]/).at(-1).trim())
    .filter((head) => !head.startsWith('@'));
  for (const head of heads)
    assert.match(
      head,
      /^(html:has\()?\.pub\.pub\[data-pub='pay'\].*,\.pub\.pub\[data-pub='receipt'\]/,
    );
  assert.deepEqual(pageGuardProblems(css, 'pub-look'), []);
  const { dark } = studioTokens('journal', 'green');
  assert.ok(
    css
      .split('@media (prefers-color-scheme: dark)')[1]
      .includes(`--pub-ground:${dark.bg};`),
  );
});

test('a mode the creator fixed holds, whatever the phone is set to', () => {
  for (const mode of ['light', 'dark']) {
    const { css } = pubLook(profile({ mode }), API);
    assert.doesNotMatch(css, /prefers-color-scheme/);
    assert.ok(css.includes(`color-scheme:${mode};`));
    const tokens = studioTokens('journal', 'green')[mode];
    assert.ok(css.includes(`--pub-ground:${tokens.bg};`));
  }
});

test('a name the style’s face can’t draw is set in Inter', () => {
  const displayName = 'Ɓala Ɗan';
  const style = STUDIO_STYLE_IDS.find(
    (id) => id !== 'classic' && needsInter(id, displayName),
  );
  assert.ok(style);
  const { css } = pubLook(profile({ style }, { displayName }), API);
  assert.match(css, /--pub-display:'Studio Inter'/);
});

test('only plain values reach the page', () => {
  const tokens = pubTokens(
    {
      light: { bg: 'red;} body{display:none', card: '#ffffff', el2: '#eeeeee' },
      dark: {},
    },
    'light',
  );
  assert.equal(tokens['--pub-ground'], undefined);
  assert.equal(tokens['--pub-card'], '#ffffff');
});

// Giving pages and the giver's receipt (batch 11, approved 27 Dec 2026) wear the organisation's style.
const org = (style, accent = null) => ({
  name: 'Grace Assembly',
  look: { style, accent },
});

test('an organisation on Classic is lilac; any other style reaches its own pages only', () => {
  assert.equal(giftLook(org('classic')), null);
  assert.equal(giftLook(org('classic', 'green')), null);
  const { style, css } = giftLook(org('linen'));
  assert.equal(style, 'linen');
  const heads = css
    .replace(/@font-face\{[^}]*\}/g, '')
    .split('{')
    .slice(0, -1)
    .map((part) => part.split(/[;}]/).at(-1).trim());
  for (const head of heads)
    assert.match(
      head,
      /^(html:has\()?\.pub\.pub\[data-pub='give'\].*,\.pub\.pub\[data-pub='gift'\]/,
    );
  // Paying the gift too (28 Dec 2026), on a page of its own name: a tip's is never dressed by this.
  assert.match(css, /data-pub='gift-pay'/);
  assert.doesNotMatch(css, /data-pub='(pay|receipt|checkout)'/);
  assert.deepEqual(pageGuardProblems(css, 'gift-look'), []);
});

test('a giving page has no light or dark setting, so it takes its style’s own', () => {
  for (const [style, mode] of [
    ['stage', 'dark'],
    ['linen', 'light'],
  ]) {
    const { css } = giftLook(org(style));
    assert.doesNotMatch(css, /prefers-color-scheme/);
    assert.ok(css.includes(`color-scheme:${mode};`));
    assert.ok(css.includes(`--pub-ground:${studioTokens(style)[mode].bg};`));
  }
  // The accent the organisation chose is its button's.
  const green = studioTokens('linen', 'green').light;
  assert.ok(giftLook(org('linen', 'green')).css.includes(green.acc));
});
