import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TRIAL_COMMENT_MAX,
  trialAnswerSchema,
  trialNotNowSchema,
} from '../dist/index.js';

const three = {
  card: 'three',
  dashboard: 'new',
  ease: 'okay',
  hard: ['add_bank', 'withdraw'],
  comment: 'Show me where to add my bank.',
};
const ok = (value) => trialAnswerSchema.safeParse(value).success;

test('three questions: the first is needed, the rest is not', () => {
  assert.deepEqual(trialAnswerSchema.parse(three), three);
  assert.ok(ok({ ...three, hard: [], comment: null }));
  const { ease: _, ...without } = three;
  assert.equal(ok(without), false);
  assert.equal(ok({ ...three, ease: 'great' }), false);
});

test('"Nothing was hard" never comes with a hard thing, and nothing is said twice', () => {
  assert.ok(ok({ ...three, hard: ['nothing'] }));
  assert.equal(ok({ ...three, hard: ['nothing', 'withdraw'] }), false);
  assert.equal(ok({ ...three, hard: ['withdraw', 'withdraw'] }), false);
  assert.equal(ok({ ...three, hard: ['everything'] }), false);
});

test('the three questions can come from the app; which dashboard is easier can’t', () => {
  assert.ok(ok({ ...three, dashboard: 'app' }));
  assert.equal(ok({ ...three, dashboard: 'phone' }), false);
  assert.equal(
    ok({ card: 'easier', dashboard: 'app', easier: 'new', comment: null }),
    false,
  );
});

test('which one is easier: the choice is needed', () => {
  const last = { card: 'easier', dashboard: 'old', easier: 'same' };
  assert.ok(ok({ ...last, comment: null }));
  assert.equal(ok({ card: 'easier', dashboard: 'old', comment: null }), false);
  // One card's answers can't ride on the other.
  assert.equal(ok({ ...last, comment: null, ease: 'easy' }), false);
});

test('their words are capped, trimmed, and kept without control characters', () => {
  const said = (comment) =>
    trialAnswerSchema.parse({ ...three, comment }).comment;
  assert.equal(said('  a\u0000b\nc  '), 'ab\nc');
  assert.equal(said('   '), null);
  assert.equal(said('x'.repeat(TRIAL_COMMENT_MAX)).length, TRIAL_COMMENT_MAX);
  assert.equal(
    ok({ ...three, comment: 'x'.repeat(TRIAL_COMMENT_MAX + 1) }),
    false,
  );
});

test('"Not now" names one of the two cards', () => {
  assert.ok(trialNotNowSchema.safeParse({ card: 'easier' }).success);
  assert.equal(trialNotNowSchema.safeParse({ card: 'both' }).success, false);
});
