import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  consentFeeLine,
  feeRaisedLine,
  feeExample,
  feeFormOf,
  feeSettingOfForm,
} from '../src/lib/developers/app-fee-words.ts';

// Public API step 9 (boards F1 and F5): the app fee in words, from the setting alone.

test('F5: a percent fee shows the board’s line and the ₦5,000 example', () => {
  assert.deepEqual(
    consentFeeLine('Example Books', {
      kind: 'percent',
      bps: 500,
      isNew: false,
    }),
    {
      tone: 'fee',
      title: 'Adds 5% to each tip to you, paid by supporters',
      isNew: false,
      say: 'On a ₦5,000 tip, the supporter pays ₦5,250 and Example Books gets ₦250. You still get your tip less TipMe’s usual fee.',
    },
  );
});

test('F5: a fixed fee', () => {
  assert.deepEqual(
    consentFeeLine('Example Books', {
      kind: 'fixed',
      amount: '10000',
      isNew: false,
    }),
    {
      tone: 'fee',
      title: 'Adds ₦100 to each tip to you, paid by supporters',
      isNew: false,
      say: 'On a ₦5,000 tip, the supporter pays ₦5,100. You still get your tip less TipMe’s usual fee.',
    },
  );
});

test('F5: a raised fee names the old one and keeps it until Allow', () => {
  assert.deepEqual(
    consentFeeLine('Example Books', {
      kind: 'percent',
      bps: 700,
      isNew: true,
      was: { kind: 'percent', bps: 500 },
    }),
    {
      tone: 'fee',
      title: 'Its fee goes up: 5% → 7% of each tip, paid by supporters',
      isNew: true,
      say: 'Until you allow it, tips to you keep the 5% fee. Your other permissions stay as they are.',
    },
  );
});

test('F5: a direct recipient is told no fee reaches their tips; no fee is no line', () => {
  assert.deepEqual(consentFeeLine('Example Books', { none: 'route' }), {
    tone: 'none',
    title: 'No fee on tips to you',
    isNew: false,
    say: 'Example Books adds a fee to some tips, but it can’t add one to yours. Supporters pay only the tip.',
  });
  assert.equal(consentFeeLine('Example Books', null), null);
  assert.equal(consentFeeLine('Example Books', undefined), null);
});

test('F1: the worked example on a ₦5,000 tip', () => {
  assert.deepEqual(feeExample({ kind: 'percent', bps: 500 }), {
    paysMinor: '525000',
    feeMinor: '25000',
  });
  assert.deepEqual(feeExample({ kind: 'fixed', amount: '10000' }), {
    paysMinor: '510000',
    feeMinor: '10000',
  });
  assert.equal(feeExample({ kind: 'none' }), null);
});

test('F1: the form reads a setting and gives one back; bad input is refused', () => {
  assert.deepEqual(feeFormOf({ kind: 'percent', bps: 250 }), {
    kind: 'percent',
    percent: '2.5',
    naira: '',
  });
  assert.deepEqual(feeFormOf({ kind: 'fixed', amount: '10000' }), {
    kind: 'fixed',
    percent: '',
    naira: '100',
  });
  assert.deepEqual(feeFormOf(undefined), {
    kind: 'none',
    percent: '',
    naira: '',
  });
  assert.deepEqual(
    feeSettingOfForm({ kind: 'percent', percent: '2.5', naira: '' }),
    { kind: 'percent', bps: 250 },
  );
  assert.deepEqual(
    feeSettingOfForm({ kind: 'fixed', percent: '', naira: '100' }),
    { kind: 'fixed', amount: '10000' },
  );
  assert.deepEqual(
    feeSettingOfForm({ kind: 'none', percent: '9', naira: '' }),
    {
      kind: 'none',
    },
  );
  assert.equal(
    feeSettingOfForm({ kind: 'percent', percent: '2.555', naira: '' }),
    null,
  );
  assert.equal(
    feeSettingOfForm({ kind: 'fixed', percent: '', naira: '0' }),
    null,
  );
  assert.equal(
    feeSettingOfForm({ kind: 'fixed', percent: '', naira: '1.5' }),
    null,
  );
});

test('F1: a raise says who must allow it again; a cut or no change says nothing', () => {
  assert.equal(
    feeRaisedLine({ kind: 'percent', bps: 500 }, { kind: 'percent', bps: 700 }),
    'Saved. Your fee goes up from 5% to 7% only for people who allow it again: TipMe shows them the new fee the next time your app sends them to connect. Until then their tips keep 5%.',
  );
  assert.equal(
    feeRaisedLine({ kind: 'percent', bps: 700 }, { kind: 'percent', bps: 500 }),
    null,
  );
  assert.equal(feeRaisedLine(undefined, { kind: 'percent', bps: 500 }), null);
  assert.equal(
    feeRaisedLine({ kind: 'none' }, { kind: 'percent', bps: 500 }),
    null,
  );
});

test('F5 test mode: the board’s test line, with no money paid', () => {
  assert.deepEqual(
    consentFeeLine(
      'Example Books',
      { kind: 'percent', bps: 500, isNew: false },
      { test: true },
    ),
    {
      tone: 'fee',
      title: 'Adds 5% to each test tip',
      isNew: false,
      say: 'Test tips use no real money, so no one pays it.',
    },
  );
});
