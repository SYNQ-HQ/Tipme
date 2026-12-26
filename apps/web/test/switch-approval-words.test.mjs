import assert from 'node:assert/strict';
import { test } from 'node:test';
import { switchApprovalWords } from '../src/lib/switch-approval-words.ts';

// Admin Switches page: what the change button says, and the hint beside it. Live payments hold
// (spec 2026-12-14): off at once for one person, on needs a second.

const LONE =
  'This moves money, so another qualified person approves. A lone admin changes it alone, with an alert.';

test('a money switch asks for approval both ways, with today’s hint', () => {
  const item = { money: true, closesAlone: false };
  assert.deepEqual(switchApprovalWords(item, true), {
    submit: 'Ask for approval',
    hint: LONE,
  });
  assert.deepEqual(switchApprovalWords(item, false), {
    submit: 'Ask for approval',
    hint: LONE,
  });
});

test('any other switch turns on or off at once, with no hint', () => {
  const item = { money: false, closesAlone: false };
  assert.deepEqual(switchApprovalWords(item, true), {
    submit: 'Turn on',
    hint: null,
  });
  assert.deepEqual(switchApprovalWords(item, false), {
    submit: 'Turn off',
    hint: null,
  });
});

test('public pages: on asks for approval, off is at once, and neither says money', () => {
  const item = { money: false, secondPerson: true, closesAlone: true };
  const on = switchApprovalWords(item, true);
  const off = switchApprovalWords(item, false);
  assert.equal(on.submit, 'Ask for approval');
  assert.match(on.hint, /another qualified person approves/);
  assert.equal(off.submit, 'Turn off now');
  assert.match(off.hint, /at once/);
  for (const { hint } of [on, off]) assert.doesNotMatch(hint, /money|checkout/);
  // An API from before the field: as any other switch.
  assert.equal(
    switchApprovalWords({ money: false, closesAlone: false }, true).hint,
    null,
  );
});

test('live payments: off is at once, on asks for approval; the hint says both', () => {
  const item = { money: true, closesAlone: true };
  const hint =
    'Turning this off closes checkout at once. Turning it back on asks a second person when one is available.';
  assert.deepEqual(switchApprovalWords(item, false), {
    submit: 'Turn off now',
    hint,
  });
  assert.deepEqual(switchApprovalWords(item, true), {
    submit: 'Ask for approval',
    hint,
  });
});
