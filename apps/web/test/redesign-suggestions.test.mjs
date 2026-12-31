import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  styleFromQuery,
  suggestionMayShow,
  suggestionWords,
  teamFull,
} from '../src/lib/redesign-suggestions.ts';

// Home's one quiet suggestion (approved on the review board, 31 Dec 2026, batch 42).

/** The words as they read, with whose money each amount is: [own] hides with "Hide amounts". */
const read = (parts) =>
  parts
    .map((part) =>
      typeof part === 'string'
        ? part
        : 'own' in part
          ? `[own ${part.own}]`
          : `[price ${part.price}]`,
    )
    .join('');
const words = (suggestion, price = '300000') => {
  const { title, body, action, href } = suggestionWords(suggestion, price);
  return [read(title), read(body), action, href];
};

test('a first free code, from the days they were tipped', () => {
  assert.deepEqual(words({ kind: 'first_code', daysTipped: 21, days: 30 }), [
    'You were tipped on 21 of the last 30 days',
    'Give a place its own code, and see what it brings. Your first one is free.',
    'Make a code',
    '/dashboard/campaigns',
  ]);
});

test('what Pro would have left them: their money hides, Pro’s price doesn’t', () => {
  assert.deepEqual(
    words({ kind: 'saving', savedMinor: '64000', tipsMinor: '18200000' }),
    [
      'On Pro you’d have kept [own 64000] more last month',
      'That’s after paying [price 300000] for it. You got [own 18200000] in tips.',
      'See Pro',
      '/dashboard/pro',
    ],
  );
});

test('one code that works, and no room for another', () => {
  assert.deepEqual(
    words({ kind: 'more_codes', code: 'Salon mirror', tips: 8, of: 24 }),
    [
      'Salon mirror brought 8 of your last 24 tips',
      'Pro gives your other places their own codes too. [price 300000] a month.',
      'See Pro',
      '/dashboard/pro',
    ],
  );
  assert.equal(
    words({ kind: 'more_codes', code: 'Till', tips: 24, of: 24 })[0],
    'Till brought all of your last 24 tips',
  );
});

test('a style they keep trying opens their page with it on', () => {
  assert.deepEqual(words({ kind: 'style', style: 'stage', times: 3 }), [
    'Still thinking about Stage?',
    'You’ve tried it 3 times. It comes with Pro, [price 300000] a month.',
    'See it on my page',
    '/dashboard/studio?style=stage',
  ]);
});

test('no price is ever made up', () => {
  for (const suggestion of [
    { kind: 'saving', savedMinor: '64000', tipsMinor: '18200000' },
    { kind: 'more_codes', code: 'Till', tips: 8, of: 24 },
    { kind: 'style', style: 'stage', times: 3 },
  ])
    assert.equal(suggestionWords(suggestion, null), null, suggestion.kind);
  assert.ok(suggestionWords({ kind: 'first_code', daysTipped: 3, days: 30 }));
});

test('it waits while anything more important is on Home', () => {
  const calm = {
    notices: 0,
    setup: false,
    needsCheck: false,
    asked: false,
    suspended: false,
    pageOffline: false,
  };
  assert.equal(suggestionMayShow(calm), true);
  for (const more of [
    { notices: 1 },
    { setup: true },
    { needsCheck: true },
    { asked: true },
    { suspended: true },
    { pageOffline: true },
  ])
    assert.equal(
      suggestionMayShow({ ...calm, ...more }),
      false,
      JSON.stringify(more),
    );
});

test('the Studio opens with a style only when it is a real one', () => {
  assert.equal(styleFromQuery('stage'), 'stage');
  for (const value of ['', 'Stage', 'toString', 'nope', null])
    assert.equal(styleFromQuery(value), null, String(value));
});

test('a full free team hears of Business Pro only where it can be bought, with the live price', () => {
  const full = {
    open: true,
    owner: true,
    paused: false,
    usage: { plan: 'free', staff: { used: 3, limit: 3 } },
    canBuy: true,
    priceMinor: '500000',
  };
  assert.deepEqual(teamFull(full), {
    title: 'All 3 of your staff spots are used',
    room: 'Business Pro has room for 25 staff and 25 places.',
    priceMinor: '500000',
  });
  for (const other of [
    { open: false },
    { owner: false },
    { paused: true },
    { usage: undefined },
    { usage: { plan: 'free', staff: { used: 2, limit: 3 } } },
    { usage: { plan: 'pro', staff: { used: 25, limit: 25 } } },
    { canBuy: false },
    { priceMinor: null },
  ])
    assert.equal(teamFull({ ...full, ...other }), null, JSON.stringify(other));
});
