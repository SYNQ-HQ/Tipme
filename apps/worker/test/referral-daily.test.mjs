import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Referral links (spec 2026-12-08 §10): the daily job deletes expired device marks and moves
// referrals through their stages. Like every retention job it takes no switch.
const source = readFileSync(
  new URL('../src/job-worker.ts', import.meta.url),
  'utf8',
);
const daily = source.slice(
  source.indexOf('if (job.name === ANALYTICS_DAILY_JOB)'),
);
const block = daily.slice(0, daily.indexOf("return 'rolled_up';"));

test('the daily analytics job purges device marks, then advances referral stages', () => {
  const purge = block.indexOf('purgeExpiredDeviceMarks(');
  const advance = block.indexOf('advanceReferralStages(');
  assert.ok(purge > 0, 'purgeExpiredDeviceMarks is called');
  assert.ok(advance > purge, 'advanceReferralStages follows it');
});

test('the referral steps read no switch and add no schedule', () => {
  const code = block
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(
    code,
    /featureOn|FeatureSwitch|readFeature|referrals_enabled/,
  );
  // Not by name either: the steps never mention the switches' names.
  assert.doesNotMatch(code, /['"]referrals['"]|referral_device_match/);
  assert.equal(source.match(/id: ANALYTICS_DAILY_JOB/g)?.length, 1);
  assert.doesNotMatch(source, /REFERRAL_DAILY_JOB/);
});
