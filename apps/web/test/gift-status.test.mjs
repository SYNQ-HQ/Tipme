import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  currentGiftToken,
  giftTokenKey,
} from '../src/lib/giving/pending-gift.ts';

// TipMe Giving, Task 12 (spec §6.1 "Receipts", §8): the giver's receipt page. The card is TSX:
// transpiled with the project's TypeScript into a cache folder inside the app, then rendered.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = new URL(
  '../node_modules/.cache/gift-status-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
writeFileSync(
  new URL('gift-receipt-card.mjs', out),
  ts.transpileModule(
    readFileSync(
      new URL(
        '../src/components/giving/gift-receipt-card.tsx',
        import.meta.url,
      ),
      'utf8',
    ),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
);
const { GiftReceiptCard, GIFT_FINAL } = await import(
  new URL('gift-receipt-card.mjs', out)
);
const { renderToStaticMarkup } = require('react-dom/server');
const { createElement } = require('react');
const { GIVING_COPY } = await import('@tipme/contracts/copy');

const receipt = (over = {}) => ({
  reference: 'GIFT-7K2M9Q',
  organisation: { name: 'Grace Assembly', slug: 'grace', logoPath: null },
  branch: null,
  category: 'Offering',
  amountMinor: '1000000',
  createdAt: '2026-11-22T10:32:00.000Z',
  status: 'pending',
  paidVia: 'Paid via TipMe for Grace Assembly',
  ...over,
});
const render = (over) =>
  renderToStaticMarkup(
    createElement(GiftReceiptCard, {
      receipt: receipt(over),
      amount: createElement('span', { className: 'money' }, '₦10,000'),
      date: '22 Nov 2026, 11:32',
    }),
  );

test('the receipt is pending until read-back says succeeded', () => {
  const pending = render({ status: 'pending' });
  assert.ok(pending.includes(GIVING_COPY.receipt.pendingLine));
  assert.ok(
    pending.includes('We’re confirming your gift with our payment partner.'),
  );
  assert.match(pending, /<h1>Checking your gift<\/h1>/);
  // Never the success heading, the tick or the "Paid via" line while it is pending.
  assert.ok(
    !pending.includes(GIVING_COPY.receipt.successTitle('Grace Assembly')),
  );
  assert.ok(!pending.includes('Paid via'));
  assert.ok(!pending.includes('gift-receipt__tick'));
  // Flipping the row to successful shows it.
  const done = render({ status: 'successful' });
  assert.ok(done.includes(GIVING_COPY.receipt.successTitle('Grace Assembly')));
  assert.ok(done.includes('Paid via TipMe for Grace Assembly'));
  assert.ok(!done.includes(GIVING_COPY.receipt.pendingLine));
});

test('the details: organisation, category, amount, time, reference, status; the branch only when there is one', () => {
  const html = render({ status: 'successful', branch: 'Ikeja' });
  for (const text of [
    'Grace Assembly',
    'Ikeja',
    'Offering',
    '₦10,000',
    '22 Nov 2026, 11:32',
    'GIFT-7K2M9Q',
    'Confirmed',
  ])
    assert.ok(html.includes(text), text);
  assert.ok(!render({ status: 'successful' }).includes('Branch'));
});

test('failed and refunded say so and never claim success', () => {
  const failed = render({ status: 'failed' });
  assert.match(failed, /<h1>This gift didn’t go through<\/h1>/);
  assert.ok(!failed.includes('Paid via'));
  assert.ok(!failed.includes('Thank you for giving'));
  const refunded = render({ status: 'refunded' });
  assert.match(refunded, /<h1>This gift was refunded<\/h1>/);
  assert.ok(!refunded.includes('Paid via'));
});

test('the live region is the same element in every state, and the page names no partner', () => {
  for (const status of ['pending', 'successful', 'failed', 'refunded']) {
    const html = render({ status });
    assert.match(html, /role="status" aria-live="polite"/);
    assert.doesNotMatch(html, /bachs|wallet/i);
  }
  // The polling stops on the states that won't change on their own.
  assert.deepEqual([...GIFT_FINAL].sort(), [
    'failed',
    'refunded',
    'successful',
  ]);
});

test('the token comes from the fragment, else from the tab’s session', () => {
  const storage = {
    getItem: (key) => (key === giftTokenKey('g1') ? 'kept' : null),
  };
  assert.equal(currentGiftToken('g1', '#t=abc', storage), 'abc');
  assert.equal(currentGiftToken('g1', '', storage), 'kept');
  assert.equal(currentGiftToken('g2', '', storage), null);
  assert.equal(currentGiftToken('g1', '#other=1', undefined), null);
  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(currentGiftToken('g1', '', throwing), null);
  // A gift's key is not a tip's (pending-tip.ts), so neither opens the other's.
  assert.notEqual(giftTokenKey('x'), 'tipme.token.x');
});
