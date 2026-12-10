import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addFailureWords } from '../src/lib/collect-bank-add-words.ts';

// Final review M4: two refusals on the add happen before the email code is spent, and the 503 may
// come before or after it. The form must not say a new code is needed for them, nor that it is kept.
const NEW_CODE = 'You’ll need a new code to try again.';

test('a refusal after the code is spent says a new code is needed', () => {
  assert.equal(
    addFailureWords('PAYOUT_DESTINATION_REFUSED', 'Not added.'),
    `Not added. ${NEW_CODE}`,
  );
});

test('a refusal before the code is spent, or one that may be either, says nothing about the code', () => {
  for (const code of [
    'BANK_NAME_UNKNOWN',
    'PAYOUT_PROVIDER_UNAVAILABLE',
    'PROVIDER_OUTCOME_UNKNOWN',
    'BANK_RECHECK_LATER',
    'NAME_LOCKED',
    'WITHDRAWALS_PAUSED',
  ]) {
    const said = addFailureWords(code, 'Words.');
    assert.equal(said, 'Words.', code);
    assert.ok(!/code/i.test(said), code);
  }
});

test('the add form shows BANK_NAME_UNKNOWN at the number field and keeps the code', () => {
  const form = readFileSync(
    new URL(
      '../src/app/dashboard/withdraw/collect-bank-form.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  const add = form.slice(form.indexOf('const add = once('));
  const start = add.indexOf("result.code === 'BANK_NAME_UNKNOWN'");
  const branch = add.slice(start, add.indexOf('return;', start));
  assert.ok(branch.length > 0, 'the add handles BANK_NAME_UNKNOWN');
  assert.match(branch, /setFieldErrors\(\{\s*number:/);
  assert.doesNotMatch(branch, /setCode\(''\)/);
  // The code is cleared only after that branch.
  assert.ok(
    add.indexOf("setCode('')") >
      add.indexOf("result.code === 'BANK_NAME_UNKNOWN'"),
  );
  assert.match(add, /addFailureWords\(result\.code,/);
});
