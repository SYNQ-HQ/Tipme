import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Final review M8: reviews from the backfill and the add reach people who are not verified yet, so
// the staff-facing issue words say "legal name", never "verified legal name".
test('the bank-name issue summary does not call the legal name verified', () => {
  const source = readFileSync(
    new URL('../src/operations/issues.ts', import.meta.url),
    'utf8',
  );
  const line = source
    .split('\n')
    .find((text) => text.includes("didn't clearly match"));
  assert.ok(line, 'the summary line exists');
  assert.match(line, /their legal name\./);
  assert.doesNotMatch(line, /verified/);
});
