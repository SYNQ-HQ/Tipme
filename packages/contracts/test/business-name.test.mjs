import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUSINESS_NAME_CHANGES_A_YEAR,
  BUSINESS_NAME_NOTICES,
  BUSINESS_NAME_REFUSALS,
  businessNameChangeSchema,
  nextNameChange,
  opsNameRefusalSchema,
} from '../dist/index.js';

// A new name for a business (board batch 49, owner 1 Jan 2027; ADR-0030).

const name = (text) => businessNameChangeSchema.safeParse({ name: text });

test('a new name is tidied, 1 to 80 characters, and leads nowhere', () => {
  assert.equal(
    name('  Mama   Put\u200b Kitchen ').data.name,
    'Mama Put Kitchen',
  );
  assert.ok(name('É'.repeat(80)).success);
  for (const bad of [
    '',
    '   ',
    'x'.repeat(81),
    'mamaput.com',
    'hello@mamaput.ng',
    'Call 0803 123 4567',
  ])
    assert.equal(name(bad).success, false, bad);
  assert.equal(
    businessNameChangeSchema.safeParse({ name: 'Ok', slug: 'x' }).success,
    false,
  );
});

test('three in any 12 months, and the day the next one opens', () => {
  assert.equal(BUSINESS_NAME_CHANGES_A_YEAR, 3);
  const now = new Date('2027-01-01T12:00:00Z');
  const ago = [
    '2026-05-14T09:00:00Z',
    '2026-08-01T09:00:00Z',
    '2026-12-20T09:00:00Z',
  ].map((at) => new Date(at));
  assert.deepEqual(nextNameChange([], now), { left: 3, nextOn: null });
  assert.deepEqual(nextNameChange(ago.slice(1), now), {
    left: 1,
    nextOn: null,
  });
  assert.deepEqual(nextNameChange(ago, now), {
    left: 0,
    nextOn: '2027-05-13T23:00:00.000Z',
  });
  // It says a day, so it opens as that day starts in Lagos, whatever the hour of the old one.
  assert.equal(nextNameChange(ago, new Date('2027-05-13T22:59:59Z')).left, 0);
  assert.equal(nextNameChange(ago, new Date('2027-05-13T23:00:00Z')).left, 1);
  // 29 February has no anniversary: the next day does.
  assert.equal(
    nextNameChange(
      [1, 2, 3].map(() => new Date('2028-02-29T09:00:00Z')),
      new Date('2028-03-01T09:00:00Z'),
    ).nextOn,
    '2029-02-28T23:00:00.000Z',
  );
});

test('staff refuse for a reason the owner reads, with their own note beside it', () => {
  const reason = 'Another restaurant in Lagos trades as this.';
  for (const id of Object.keys(BUSINESS_NAME_REFUSALS))
    assert.ok(opsNameRefusalSchema.safeParse({ refusal: id, reason }).success);
  assert.equal(
    opsNameRefusalSchema.safeParse({ refusal: 'because', reason }).success,
    false,
  );
  assert.equal(
    opsNameRefusalSchema.safeParse({ refusal: 'other_business' }).success,
    false,
  );
  assert.equal(
    BUSINESS_NAME_REFUSALS.other_business,
    'It looks like another business’s name.',
  );
});

test('what the owners are told', () => {
  const yes = BUSINESS_NAME_NOTICES.approved('Mama Put Kitchen', false);
  assert.equal(yes.title, 'Your business is now called Mama Put Kitchen');
  assert.equal(
    yes.body,
    'Customers see it now. Your address and printed codes still work.',
  );
  assert.match(
    BUSINESS_NAME_NOTICES.approved('Mama Put Kitchen', true).body,
    / Add your bank account again before you withdraw, so we can check it\.$/,
  );
  const no = BUSINESS_NAME_NOTICES.refused('Mama Put Hilton', 'other_business');
  assert.equal(no.title, '“Mama Put Hilton” wasn’t approved');
  assert.equal(
    no.body,
    'It looks like another business’s name. This didn’t use one of your 3 changes.',
  );
});
