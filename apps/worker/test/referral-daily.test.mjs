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

test('device marks are purged before the switch is read', () => {
  const purge = block.indexOf('purgeExpiredDeviceMarks(');
  const read = block.indexOf('featureOn(');
  assert.ok(purge > 0, 'purgeExpiredDeviceMarks is called');
  assert.ok(read > purge, 'the switch is read after the purge');
});

test('stages move whatever the switch; only notices follow it', () => {
  const code = block
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  assert.match(code, /featureOn\(database\.db, 'referrals'\)/);
  // Prettier may wrap the call and add a trailing comma.
  const advance = code.search(
    /advanceReferralStages\(database\.db, \{ now, notices: referralsOn,? \}\)/,
  );
  assert.ok(
    advance > 0,
    'stages are advanced with notices following the switch',
  );
  assert.ok(
    code.indexOf('handleReferralNotices(') > advance,
    'the notices handler follows the stages',
  );
});

// ensureSchedule( appears 15 times in job-worker.ts, counted with
// `git show 2ed8c9c6:apps/worker/src/job-worker.ts | grep -c 'ensureSchedule('` (also 15 when this
// task was written). Redis must not fill (21 Nov incident), so no schedule is added for referrals.
// 16 since the automatic emails' hourly job (26 Dec 2026), whose finished runs are removed like the rest.
// 17 since the staff line about money issues (issues.alerts, 28 Dec 2026).
// 18 since invites to get a tip (tip_invites.sweep, 28 Dec 2026).
const ENSURE_SCHEDULE_CALLS = 18;

test('still one daily schedule and no new one', () => {
  assert.equal(source.match(/id: ANALYTICS_DAILY_JOB/g)?.length, 1);
  assert.doesNotMatch(source, /id: \w*REFERRAL\w*/);
  assert.doesNotMatch(source, /REFERRAL_DAILY_JOB/);
  assert.equal(
    source.match(/ensureSchedule\(/g)?.length,
    ENSURE_SCHEDULE_CALLS,
  );
});
