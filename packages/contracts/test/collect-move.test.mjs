import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiErrorCodes,
  COLLECT_MOVE_BLOCKS,
  COLLECT_MOVE_DAYS,
  collectBankAddSchema,
  collectBankLookupSchema,
  collectMoveBlockWords,
  collectMoveEnd,
  collectMoveLastDay,
  FEATURE_SWITCH_CATALOGUE,
  SERIOUS_ACTION_PERMISSIONS,
  SERIOUS_ACTION_WORDS,
} from '../dist/index.js';

// Moving an older account to You collect (board batch 50, owner 1 Jan 2027).

const bank = {
  legalName: { first: 'Ada', last: 'Okon' },
  bankCode: '058',
  accountNumber: '0123456789',
};
const moveId = '0190a000-0000-7000-8000-000000000001';

test('the bank form takes the offer it accepts, and works without one as before', () => {
  for (const [schema, body] of [
    [collectBankLookupSchema, bank],
    [collectBankAddSchema, { ...bank, confirmed: true, emailCode: '123456' }],
  ]) {
    assert.ok(schema.safeParse(body).success);
    assert.equal(schema.parse({ ...body, moveId }).moveId, moveId);
    assert.equal(schema.safeParse({ ...body, moveId: 'x' }).success, false);
  }
});

test('an offer is two people’s, lasts 14 days, and its switch is off', () => {
  assert.equal(COLLECT_MOVE_DAYS, 14);
  assert.equal(SERIOUS_ACTION_PERMISSIONS['collect.move'], 'collect.manage');
  assert.match(SERIOUS_ACTION_WORDS['collect.move'], /You collect/);
  const entry = FEATURE_SWITCH_CATALOGUE.collect_moves;
  assert.equal(entry.default, false);
  assert.equal(entry.money, true);
  assert.equal(entry.needs, 'dashboard_redesign');
});

test('it says a day, so it ends as that day does in Lagos, whatever the hour it was made', () => {
  for (const [offered, lastDay, endsAt] of [
    ['2027-01-02T09:00:00Z', '2027-01-16', '2027-01-16T23:00:00.000Z'],
    // 23:30 UTC on the 1st is already the 2nd in Lagos.
    ['2027-01-01T23:30:00Z', '2027-01-16', '2027-01-16T23:00:00.000Z'],
    ['2027-01-01T22:59:00Z', '2027-01-15', '2027-01-15T23:00:00.000Z'],
  ]) {
    const end = collectMoveEnd(new Date(offered));
    assert.equal(end.lastDay, lastDay);
    assert.equal(end.endsAt.toISOString(), endsAt);
    assert.equal(collectMoveLastDay(end.endsAt), lastDay);
  }
});

test('every reason someone can’t move yet is an API code with words for staff', () => {
  for (const code of COLLECT_MOVE_BLOCKS) {
    assert.ok(apiErrorCodes.includes(code), code);
    assert.ok(collectMoveBlockWords(code).length > 5, code);
  }
  assert.equal(
    collectMoveBlockWords('COLLECT_MOVE_HAS_TIPS'),
    'They have had tips on it, and that can’t move yet',
  );
  // A code this list doesn't know still reads as a sentence.
  assert.equal(collectMoveBlockWords('SOMETHING_NEW'), 'They can’t move yet');
});
