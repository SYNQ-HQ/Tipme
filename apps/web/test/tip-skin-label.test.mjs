import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEMPLATE_COPY, tipWords } from '@tipme/contracts';
import {
  aroundAmount,
  skinTipLabel,
} from '../src/components/tip-skin-label.ts';

// The in-page Tip's fixed words per skin (addendum 2026-11-27-studio-creator-professional §6.5):
// part of the look, never stored. The amount still flows into the button's name (§8).

// Ruling S-R5 (WCAG 2.5.3): the name is the words the button shows, both lines and the amount.
test('Creator\'s Tip reads "Support my work" over "Give, tip or appreciate", named by what it shows', () => {
  assert.deepEqual(skinTipLabel('creator', '200000'), {
    name: 'Support my work Give, tip or appreciate ₦2,000',
    lines: ['Support my work', 'Give, tip or appreciate'],
  });
  // Minor units as a number or a bigint, and kobo, as everywhere money is written.
  assert.equal(
    skinTipLabel('creator', 250050)?.name,
    'Support my work Give, tip or appreciate ₦2,500.50',
  );
  assert.equal(
    skinTipLabel('creator', BigInt('999999999999'))?.name,
    'Support my work Give, tip or appreciate ₦9,999,999,999.99',
  );
  // No valid amount: the decided words alone.
  assert.deepEqual(skinTipLabel('creator', null), {
    name: 'Support my work Give, tip or appreciate',
    lines: ['Support my work', 'Give, tip or appreciate'],
  });
});

// Professional's pill (§6.5): "Send a ₦2,000 tip", or "Send a tip" with no valid amount. One line;
// its name is the words it shows (ruling S-R5), the heart after it decoration.
test('Professional\'s Tip reads "Send a ₦2,000 tip", or "Send a tip"', () => {
  assert.deepEqual(skinTipLabel('professional', '200000'), {
    name: 'Send a ₦2,000 tip',
  });
  assert.deepEqual(skinTipLabel('professional', 250050), {
    name: 'Send a ₦2,500.50 tip',
  });
  assert.deepEqual(skinTipLabel('professional', BigInt('999999999999')), {
    name: 'Send a ₦9,999,999,999.99 tip',
  });
  assert.deepEqual(skinTipLabel('professional', null), { name: 'Send a tip' });
});

test('every other skin keeps "Tip ₦…"', () => {
  for (const skin of [
    'clear',
    'journal',
    'stage',
    'signboard',
    'sprint',
    'tiles',
    'linen',
    'horizon',
  ]) {
    assert.equal(skinTipLabel(skin, '200000'), null, skin);
    assert.equal(skinTipLabel(skin, null), null, skin);
  }
});

// Page templates (spec 2026-11-28-page-templates §8.1, plan Task 4). A template's Tip wording
// replaces line 1 on Creator and the pill's words on Professional. Creator keeps ruling S-R5: the
// name is the visible words and the amount (ruling P-16, departing from §8.1's "{line}, tip ₦…").
test('Creator with a template reads its line over "Give, tip or appreciate"', () => {
  assert.deepEqual(
    skinTipLabel('creator', '200000', tipWords('tip-the-artist')),
    {
      name: 'Tip the artist Give, tip or appreciate ₦2,000',
      lines: ['Tip the artist', 'Give, tip or appreciate'],
    },
  );
  assert.deepEqual(
    skinTipLabel('creator', null, tipWords('fuel-my-next-video')),
    {
      name: 'Fuel my next video Give, tip or appreciate',
      lines: ['Fuel my next video', 'Give, tip or appreciate'],
    },
  );
});

// §8.1 and ruling T8: "label · amount" only when it fits the 320 px pill, else the label alone,
// named "{line}, {amount}" so the amount is always spoken. The examples are the ones that hold
// at the real Studio Inter widths (ruling R-T1a) and the measured pill (PILL_TEXT_MAX 192):
// "Tip the artist · ₦100,000" (§8.1, measured on a fallback font) is 198.4 px, over the pill, so
// ₦2,000 stands in for it.
test('Professional shows the amount only when it fits', () => {
  assert.deepEqual(
    skinTipLabel('professional', '200000', tipWords('tip-the-artist')),
    {
      name: 'Tip the artist · ₦2,000',
      text: 'Tip the artist · ₦2,000',
    },
  );
  assert.deepEqual(
    skinTipLabel('professional', '10000000', tipWords('tip-the-artist')),
    {
      name: 'Tip the artist, ₦100,000',
      text: 'Tip the artist',
    },
  );
  assert.deepEqual(
    skinTipLabel('professional', '200000', tipWords('say-thank-you')),
    {
      name: 'Say thank you · ₦2,000',
      text: 'Say thank you · ₦2,000',
    },
  );
  assert.deepEqual(
    skinTipLabel('professional', '2000000', tipWords('say-thank-you')),
    {
      name: 'Say thank you, ₦20,000',
      text: 'Say thank you',
    },
  );
  assert.deepEqual(
    skinTipLabel('professional', '200000', tipWords('support-my-work')),
    {
      name: 'Support my work, ₦2,000',
      text: 'Support my work',
    },
  );
  assert.deepEqual(
    skinTipLabel('professional', '100000000', tipWords('send-a-tip')),
    {
      name: 'Send a ₦1,000,000 tip',
      text: 'Send a ₦1,000,000 tip',
    },
  );
  // No valid amount: the label alone.
  assert.deepEqual(
    skinTipLabel('professional', null, tipWords('support-our-brand')),
    {
      name: 'Support our brand',
      text: 'Support our brand',
    },
  );
  assert.deepEqual(skinTipLabel('professional', null, tipWords('send-a-tip')), {
    name: 'Send a tip',
    text: 'Send a tip',
  });
  // The largest amount the form takes fits no label.
  for (const [id, { line }] of Object.entries(TEMPLATE_COPY.tip))
    assert.deepEqual(
      skinTipLabel('professional', '999999999999', tipWords(id)),
      { name: `${line}, ₦9,999,999,999.99`, text: line },
      id,
    );
});

test('a template’s wording never reaches a skin without template words', () => {
  for (const skin of ['clear', 'linen', 'horizon'])
    assert.equal(
      skinTipLabel(skin, '200000', tipWords('tip-the-artist')),
      null,
      skin,
    );
});

// Ruling P-13: the template pill keeps C/P's DOM, its words either side of the amount element.
test("a template pill's words either side of its amount, or none when it shows the label alone", () => {
  assert.deepEqual(aroundAmount('Say thank you · ₦2,000', '200000'), [
    'Say thank you · ',
    '',
  ]);
  assert.deepEqual(aroundAmount('Send a ₦1,000,000 tip', 100000000), [
    'Send a ',
    ' tip',
  ]);
  assert.equal(aroundAmount('Say thank you', '2000000'), null);
  assert.equal(aroundAmount('Send a tip', null), null);
});

// Tips from abroad (ADR-0018): the same words, with the dollars the button charges.
test('a tip in dollars is named in dollars, in every wording', () => {
  assert.deepEqual(skinTipLabel('creator', 1000, undefined, 'USD'), {
    name: 'Support my work Give, tip or appreciate $10',
    lines: ['Support my work', 'Give, tip or appreciate'],
  });
  assert.deepEqual(skinTipLabel('professional', 1505, undefined, 'USD'), {
    name: 'Send a $15.05 tip',
  });
  const words = tipWords('tip-the-artist');
  assert.deepEqual(skinTipLabel('professional', 1000, words, 'USD'), {
    name: 'Tip the artist · $10',
    text: 'Tip the artist · $10',
  });
  assert.deepEqual(aroundAmount('Tip the artist · $10', 1000, 'USD'), [
    'Tip the artist · ',
    '',
  ]);
  assert.deepEqual(skinTipLabel('professional', 123456789, words, 'USD'), {
    name: 'Tip the artist, $1,234,567.89',
    text: 'Tip the artist',
  });
});
