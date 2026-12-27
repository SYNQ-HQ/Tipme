import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';

// The tip card people put on their own websites, in the redesigned tip page's look (owner,
// 27 Dec 2026) while public_redesign is on. The button and badge are untouched: /embed/v1.js draws
// the same two inside other people's pages.
register('./tsx-alias-loader.mjs', import.meta.url);
const { createElement: h } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { EmbedWidget } =
  await import('../src/components/embed/embed-widget.tsx');
const { EmbedCard, EmbedSay, EmbedWho } =
  await import('../src/components/embed/embed-pieces.tsx');

const props = {
  style: 'card',
  colour: 'purple',
  label: 'Tip Ada',
  handle: 'ada',
  displayName: 'Ada Okafor',
  firstName: 'Ada',
  photo: null,
  amountsMinor: [200000, 500000, 1000000],
  startMinor: 500000,
  tag: 'menu',
  dark: false,
};
const draw = (more) =>
  renderToStaticMarkup(h(EmbedWidget, { ...props, ...more }));
const words = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

test('off, the card is exactly today’s', () => {
  const today = draw({});
  assert.equal(draw({ fresh: false }), today);
  assert.match(today, /^<div class="tmc"><div class="tw-who">/);
  assert.doesNotMatch(today, /tw-in|wordmark/);
});

test('on, the same words, amounts and link sit on a white card inside the lilac one', () => {
  const fresh = draw({ fresh: true });
  assert.match(fresh, /^<div class="tmc tmr"><div class="tw-who">/);
  const inner = fresh.slice(fresh.indexOf('class="tw-in"'));
  assert.match(inner, /Liked this\? Say thanks with a tip\./);
  assert.match(inner, /aria-pressed="true">₦5,000</);
  assert.match(inner, /href="\/@ada\?amount=5000&amp;src=menu"/);
  // The real logo, still named for screen readers; nothing said more or less than today.
  assert.match(fresh, /class="wordmark tw-logo" role="img" aria-label="TipMe"/);
  assert.equal(words(fresh), words(draw({})).replace(/ tip me$/, ''));
  assert.match(draw({ fresh: true, dark: true }), /^<div class="tmc tmr dk">/);
});

test('on, the button and the badge stay as they are', () => {
  for (const style of ['button', 'badge'])
    assert.equal(draw({ style, fresh: true }), draw({ style }));
});

test('on, a message has its own white card, with or without a person', () => {
  const say = h(EmbedSay, { big: 'No tip page here.', line: 'It isn’t live.' });
  const card = (who) =>
    renderToStaticMarkup(
      h(EmbedCard, { dark: false, fresh: true, status: true, who }, say),
    );
  assert.match(
    card(undefined),
    /^<div class="tmc tmr" role="status"><div class="tw-in">/,
  );
  assert.match(
    card(h(EmbedWho, { displayName: 'Ada', handle: 'ada', photo: null })),
    /class="tw-who".*class="tw-in"><div class="tw-say">/,
  );
});

test('the page and both builder previews read the same switch', () => {
  const source = (path) =>
    readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  for (const path of [
    'app/embed/[handle]/page.tsx',
    'app/dashboard/developers/button/page.tsx',
  ])
    assert.match(source(path), /getPublicRedesignOn\(\)/, path);
  for (const path of [
    'components/dashboard-redesign/dev-button.tsx',
    'components/dashboard-poster/developers/button-links.tsx',
  ])
    assert.match(source(path), /fresh=\{/, path);
});
