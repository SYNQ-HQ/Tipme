import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastMonthOf, proSuggestion } from '../dist/index.js';

// Which card Home shows, if any (approved on the review board, 31 Dec 2026, batch 42).
const quiet = {
  onPro: false,
  canGetPro: true,
  tipsEver: 40,
  daysTipped: 21,
  tips30: 24,
  codes: [],
  codeLimit: 1,
  styles: [],
  lastMonth: null,
  refused: [],
  restsUntil: null,
};
const now = new Date('2026-12-31T09:00:00Z');
const pick = (more = {}) =>
  proSuggestion(
    { ...quiet, hadCode: (more.codes ?? []).length > 0, ...more },
    now,
  );
const salon = { name: 'Salon mirror', tips: 8 };
const saving = { savedMinor: 64_000n, tipsMinor: 18_200_000n };

test('the first suggestion is the free code, before anything about Pro', () => {
  assert.deepEqual(pick(), { kind: 'first_code', daysTipped: 21, days: 30 });
  assert.equal(pick({ lastMonth: saving })?.kind, 'first_code');
});

test('nothing before three tips, on Pro, or while resting', () => {
  assert.equal(pick({ tipsEver: 2 }), null);
  assert.equal(pick({ onPro: true }), null);
  assert.equal(pick({ restsUntil: new Date(now.getTime() + 1) }), null);
  assert.notEqual(pick({ restsUntil: now }), null);
  // Three tips on one busy day don't make a habit: "1 of the last 30 days" is no reason for a code.
  assert.equal(pick({ daysTipped: 2 }), null);
});

test('with a code: what Pro would have saved, then more codes, then a style', () => {
  const codes = [salon];
  const styles = [{ style: 'stage', times: 3 }];
  assert.deepEqual(pick({ codes, styles, lastMonth: saving }), {
    kind: 'saving',
    savedMinor: 64_000n,
    tipsMinor: 18_200_000n,
  });
  assert.deepEqual(pick({ codes, styles }), {
    kind: 'more_codes',
    code: 'Salon mirror',
    tips: 8,
    of: 24,
  });
  assert.deepEqual(pick({ codes: [{ ...salon, tips: 2 }], styles }), {
    kind: 'style',
    style: 'stage',
    times: 3,
  });
});

test('"your first one" is never said to someone who made one and stopped it', () => {
  assert.equal(pick({ hadCode: true }), null);
});

test('a Pro card needs its reason: a real saving, a code at the limit, three tries', () => {
  const codes = [salon];
  assert.equal(
    pick({ codes, lastMonth: { savedMinor: 0n, tipsMinor: 15_000_000n } })
      ?.kind,
    'more_codes',
  );
  assert.equal(pick({ codes, codeLimit: 2 }), null);
  assert.equal(
    pick({
      codes: [{ ...salon, tips: 0 }],
      styles: [{ style: 'stage', times: 2 }],
    }),
    null,
  );
});

test('the most tried style, and the code that brought the most', () => {
  assert.equal(
    pick({
      codes: [{ ...salon, tips: 0 }],
      styles: [
        { style: 'stage', times: 3 },
        { style: 'neon', times: 5 },
      ],
    })?.style,
    'neon',
  );
  assert.equal(
    pick({ codes: [salon, { name: 'Till', tips: 11 }] })?.code,
    'Till',
  );
});

test('Pro can’t be bought here: only the free code is ever suggested', () => {
  assert.equal(pick({ canGetPro: false })?.kind, 'first_code');
  assert.equal(
    pick({ canGetPro: false, codes: [salon], lastMonth: saving }),
    null,
  );
});

test('after a month, one they said "Not now" to waits behind the others', () => {
  const styles = [{ style: 'stage', times: 3 }];
  assert.equal(pick({ refused: ['first_code'], styles })?.kind, 'style');
  // Nothing else to say: it may come back.
  assert.equal(pick({ refused: ['first_code'] })?.kind, 'first_code');
  // Oldest "Not now" first.
  assert.equal(
    pick({ refused: ['style', 'first_code'], styles })?.kind,
    'style',
  );
});

test('last month is the whole Lagos month before today', () => {
  assert.deepEqual(lastMonthOf('2026-12-31'), {
    from: '2026-11-01',
    to: '2026-11-30',
  });
  assert.deepEqual(lastMonthOf('2027-01-01'), {
    from: '2026-12-01',
    to: '2026-12-31',
  });
  assert.deepEqual(lastMonthOf('2028-03-05'), {
    from: '2028-02-01',
    to: '2028-02-29',
  });
  assert.equal(lastMonthOf('nonsense'), null);
});
