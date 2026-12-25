import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The Business old price (owner, 13 Dec 2026): the Home band and the Settings Business card both
// read the stored value from the public business price read, and strike it only above the live one.

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const BAND = '../src/components/dashboard-poster/lower/business-band.tsx';
const OFFER = '../src/components/dashboard-poster/lower/use-business-offer.ts';
const PLAN = '../src/components/dashboard-poster/settings/plan.tsx';
const CSS = '../src/components/dashboard-poster/dashboard-poster-settings.css';

test('the Home band no longer strikes a fixed landing constant; it reads the stored old price', () => {
  const src = read(BAND);
  assert.doesNotMatch(src, /WAS_MINOR|landing\/copy|PRICES/);
  assert.match(src, /useBusinessOffer/);
  assert.match(read(OFFER), /oldAmountMinor/);
  assert.match(src, /struckOldPrice/);
});

test('the Settings Business card strikes the same stored value by the same rule, with no tag', () => {
  const src = read(PLAN);
  const card = src.slice(src.indexOf('function BusinessCard'));
  assert.match(card, /oldAmountMinor/);
  assert.match(card, /struckOldPrice/);
  assert.match(card, /<del>/);
  // The reference's Business card has no Price drop tag.
  assert.doesNotMatch(card, /Price drop|dpst-planx-drop/);
});

test('the Business card’s struck price is muted, as the reference’s del.mute', () => {
  assert.match(
    read(CSS),
    /\.dpst\.dp \.dpst-bizprice del \{[^}]*color: var\(--mute\);/,
  );
});
