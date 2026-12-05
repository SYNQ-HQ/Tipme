import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COLLECT_SETTING_FIELDS } from '../src/lib/collect-settings-fields.ts';

const labels = COLLECT_SETTING_FIELDS.map((field) => field.label);
const field = (name) => COLLECT_SETTING_FIELDS.find((f) => f.name === name);

test('the ops settings screen lists the allowance and drops the two retired day fields', () => {
  assert.ok(labels.includes('Allowance with no wait (₦)'));
  assert.equal(field('allowanceMinor')?.hint, '0 to ₦500,000. 0 turns it off.');
  assert.equal(field('allowanceMinor')?.money, true);
  assert.ok(!labels.some((label) => label.startsWith('Delay applies for')));
  assert.ok(
    !labels.some((label) => label.startsWith('Daily limit applies for')),
  );
  assert.equal(field('delayForDays'), undefined);
  assert.equal(field('newDailyLimitDays'), undefined);
});

test('the daily-limit field says it applies until ID checks exist', () => {
  assert.equal(
    field('newDailyLimitMinor')?.hint,
    'New-account daily limit (₦), per Lagos day, until ID checks exist',
  );
});
