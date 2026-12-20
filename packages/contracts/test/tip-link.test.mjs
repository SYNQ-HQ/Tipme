import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EMBED_COLOURS,
  EMBED_SCRIPT_PATH,
  EMBED_STYLES,
  TIP_LINK_TAG,
  embedOptions,
  parseTipLink,
  publicApiTipSchema,
  tipIntentRequestSchema,
  tipmePaidMessage,
} from '../dist/index.js';

// Public API step 7 (plan 2026-12-19, Task 1): the words a tip link, the embed and the paid message share.

const MIN = 200000; // ₦2,000

test('a tip link starts on a whole-naira amount at or above the minimum, with a tag', () => {
  assert.deepEqual(parseTipLink('?amount=5000&src=menu', MIN), {
    startMinor: 500000,
    tag: 'menu',
  });
  assert.deepEqual(parseTipLink('amount=2000', MIN), {
    startMinor: 200000,
    tag: null,
  });
  assert.deepEqual(parseTipLink('', MIN), { startMinor: null, tag: null });
});

test('a bad amount is ignored, never an error', () => {
  for (const bad of [
    'amount=500',
    'amount=5e3',
    'amount=0',
    'amount=05000',
    'amount=1234567890',
    'amount=5000&amount=6000',
    'amount=-5000',
    'amount=5000.50',
    'amount=%205000',
    'amount=',
  ])
    assert.equal(parseTipLink(bad, MIN).startMinor, null, bad);
  // Nine digits is the most a link may carry.
  assert.equal(parseTipLink('amount=999999999', MIN).startMinor, 99999999900);
});

test('a tag is 1 to 32 letters, digits and inner dashes, kept in lower case', () => {
  for (const bad of [
    '-a',
    'a-',
    'a'.repeat(33),
    'a b',
    'a_b',
    'menu page!',
    '',
  ])
    assert.equal(
      parseTipLink(`src=${encodeURIComponent(bad)}`, MIN).tag,
      null,
      bad,
    );
  for (const good of ['a', 'menu', 'table-4', 'a'.repeat(32), '2026'])
    assert.equal(parseTipLink(`src=${good}`, MIN).tag, good, good);
  assert.equal(parseTipLink('src=a&src=b', MIN).tag, null);
  // A hand-typed capital is kept, in lower case (review m9).
  assert.equal(parseTipLink('src=Menu', MIN).tag, 'menu');
  assert.equal(parseTipLink('src=TABLE-4', MIN).tag, 'table-4');
  // A QR scan keeps its meaning and is also kept as a tag.
  assert.equal(parseTipLink('src=qr', MIN).tag, 'qr');
  assert.equal(TIP_LINK_TAG.test('qr'), true);
});

const PAGE = {
  displayName: 'Ada Obi',
  presetsMinor: [200000, 500000, 1000000],
};

test('embed options fall back to the defaults on every bad value', () => {
  assert.deepEqual(EMBED_STYLES, ['button', 'badge', 'card']);
  assert.deepEqual(EMBED_COLOURS, ['purple', 'black', 'white']);
  assert.equal(EMBED_SCRIPT_PATH, '/embed/v1.js');
  assert.deepEqual(embedOptions(new URLSearchParams(''), PAGE), {
    style: 'button',
    colour: 'purple',
    label: 'Tip Ada',
    amountsMinor: [200000, 500000, 1000000],
    tag: null,
    theme: 'light',
  });
  assert.deepEqual(
    embedOptions(
      new URLSearchParams(
        'style=huge&colour=pink&label=' +
          'x'.repeat(31) +
          '&amounts=abc&src=Bad!&theme=blue',
      ),
      PAGE,
    ),
    embedOptions(new URLSearchParams(''), PAGE),
  );
  // A label with markup characters is not plain words.
  assert.equal(
    embedOptions(new URLSearchParams('label=<b>Hi</b>'), PAGE).label,
    'Tip Ada',
  );
});

test('embed options keep good values and only amounts that are presets', () => {
  assert.deepEqual(
    embedOptions(
      new URLSearchParams(
        'style=card&colour=black&label=Buy me jollof&amounts=5000,7000,2000&src=blog&theme=dark',
      ),
      PAGE,
    ),
    {
      style: 'card',
      colour: 'black',
      label: 'Buy me jollof',
      amountsMinor: [500000, 200000],
      tag: 'blog',
      theme: 'dark',
    },
  );
  // Plain objects (Next.js searchParams) work too; a repeated value is not one choice.
  assert.equal(
    embedOptions({ style: ['card', 'badge'] }, PAGE).style,
    'button',
  );
  assert.equal(embedOptions({ style: 'badge' }, PAGE).style, 'badge');
  assert.deepEqual(
    embedOptions({ amounts: '7000' }, PAGE).amountsMinor,
    PAGE.presetsMinor,
  );
});

test('tipme:paid carries exactly the tip id, amount and currency', () => {
  const message = tipmePaidMessage({
    publicId: 'tip_0123456789abcdefABCDEF01',
    amountMinor: '500000',
    currency: 'NGN',
  });
  assert.deepEqual(message, {
    type: 'tipme:paid',
    tip: 'tip_0123456789abcdefABCDEF01',
    amount: '500000',
    currency: 'NGN',
  });
  assert.deepEqual(Object.keys(message).sort(), [
    'amount',
    'currency',
    'tip',
    'type',
  ]);
  assert.equal(
    tipmePaidMessage({
      publicId: 'not-a-tip',
      amountMinor: '5',
      currency: 'NGN',
    }),
    null,
  );
  assert.equal(
    tipmePaidMessage({
      publicId: 'tip_0123456789abcdefABCDEF01',
      amountMinor: '5',
      currency: 'USD',
    }),
    null,
  );
});

test('the tip intent keeps a good tag and drops a malformed one', () => {
  const quoteId = '7d1c3c1e-6c55-4c39-9df1-2f0b8f0f9a11';
  assert.equal(
    tipIntentRequestSchema.parse({ quoteId, tag: 'menu' }).tag,
    'menu',
  );
  assert.equal(
    tipIntentRequestSchema.parse({ quoteId, tag: 'Menu' }).tag,
    'menu',
  );
  for (const bad of ['a b', 5, '-x', 'a'.repeat(33)])
    assert.equal(
      tipIntentRequestSchema.parse({ quoteId, tag: bad }).tag,
      undefined,
    );
});

test('the public tip carries its link tag, or null', () => {
  const tip = {
    object: 'tip',
    id: 'tip_0123456789abcdefABCDEF01',
    mode: 'live',
    status: 'paid',
    page: 'ada',
    amount: '500000',
    fee: '15000',
    business_share: '0',
    net: '485000',
    currency: 'NGN',
    supporter_name: null,
    source: 'tipme',
    key: null,
    checkout: null,
    tag: null,
    created_at: '2026-12-19T10:00:00.000Z',
    paid_at: '2026-12-19T10:00:00.000Z',
  };
  assert.equal(publicApiTipSchema.parse(tip).tag, null);
  assert.equal(publicApiTipSchema.parse({ ...tip, tag: 'menu' }).tag, 'menu');
  // A webhook delivery frozen before tags existed (a retry or a resend) has none (review m11).
  const { tag: _none, ...older } = tip;
  assert.equal(publicApiTipSchema.parse(older).tag, undefined);
});
