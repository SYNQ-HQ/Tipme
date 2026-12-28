import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catchUpMissedRuns, doneKey, latestRun } from '../dist/catch-up.js';

const lagos = (iso) => new Date(`${iso}+01:00`);
const WEEKLY = { job: 'weekly', every: 'week', hour: 7 };
const MONTHLY = { job: 'monthly', every: 'month', hour: 7 };
const NIGHTLY = { job: 'nightly', every: 'night', hour: 1 };
const HOUR = 3_600_000;
// Monday 4 January 2027.
const at = (job, iso) => latestRun(job, lagos(iso));

test('the weekly run is caught up from Monday 07:00 to Thursday 07:00', () => {
  const due = { job: 'weekly', period: '2027-01-04', delayMs: 0 };
  assert.deepEqual(at(WEEKLY, '2027-01-04T07:00:00'), {
    ...due,
    tooLate: false,
  });
  assert.equal(at(WEEKLY, '2027-01-07T06:59:59').tooLate, false);
  assert.deepEqual(at(WEEKLY, '2027-01-07T07:00:00'), {
    ...due,
    tooLate: true,
  });
  // Before Monday 07:00 the schedule itself still has it to do.
  assert.equal(at(WEEKLY, '2027-01-04T06:59:59'), null);
  assert.equal(at(WEEKLY, '2027-01-10T23:59:59').period, '2027-01-04');
});

test('the monthly run is caught up from the 1st to the 8th, 07:00', () => {
  assert.equal(at(MONTHLY, '2027-01-01T06:59:59'), null);
  assert.deepEqual(at(MONTHLY, '2027-01-01T07:00:00'), {
    job: 'monthly',
    period: '2027-01-01',
    delayMs: 0,
    tooLate: false,
  });
  assert.equal(at(MONTHLY, '2027-01-08T06:59:59').tooLate, false);
  assert.equal(at(MONTHLY, '2027-01-08T07:00:00').tooLate, true);
});

test('the nightly run is caught up any time that day', () => {
  assert.equal(at(NIGHTLY, '2027-01-04T00:59:59'), null);
  assert.deepEqual(at(NIGHTLY, '2027-01-04T01:00:00'), {
    job: 'nightly',
    period: '2027-01-04',
    delayMs: 0,
    tooLate: false,
  });
  assert.equal(at(NIGHTLY, '2027-01-04T23:59:59').tooLate, false);
});

test('a late report waits for the morning; the nightly job does not', () => {
  assert.equal(at(WEEKLY, '2027-01-04T20:59:59').delayMs, 0);
  assert.equal(at(WEEKLY, '2027-01-04T21:00:00').delayMs, 10 * HOUR);
  assert.equal(at(WEEKLY, '2027-01-05T03:00:00').delayMs, 4 * HOUR);
  assert.equal(at(MONTHLY, '2027-01-31T22:00:00').delayMs, 9 * HOUR);
  assert.equal(at(NIGHTLY, '2027-01-05T03:00:00').delayMs, 0);
});

function setup({ now, done = [], failures = 0 }) {
  const added = [];
  const logs = [];
  let left = failures;
  const log = (entry) => logs.push(entry);
  const caught = catchUpMissedRuns({
    queue: {
      add: async (name, _data, opts) => {
        if (left-- > 0) throw new Error('redis is away');
        added.push([name, opts]);
      },
    },
    marks: { exists: async (key) => (done.includes(key) ? 1 : 0) },
    prefix: 'tipme',
    jobs: [WEEKLY, MONTHLY, NIGHTLY],
    now: () => lagos(now),
    logger: { info: log, warn: log },
    retryMs: 1,
  });
  return { added, logs, caught };
}

test('only runs with no mark are queued, under one ID per period', async () => {
  const { added, logs, caught } = setup({
    now: '2027-01-04T09:00:00',
    done: [doneKey('tipme', 'monthly', '2027-01-01')],
  });
  await caught.ready;
  assert.deepEqual(
    added.map(([name, opts]) => [name, opts.jobId, opts.delay]),
    // Three minutes on: a run cut short by the restart has let go of its lock by then.
    [
      ['weekly', 'catch-up.weekly.2027-01-04', 180_000],
      ['nightly', 'catch-up.nightly.2027-01-04', 180_000],
    ],
  );
  assert.equal(logs.length, 2);
});

test('a run it is too late for is said in the log and left', async () => {
  const { added, logs, caught } = setup({ now: '2027-01-10T09:00:00' });
  await caught.ready;
  assert.deepEqual(
    added.map(([name]) => name),
    ['nightly'],
  );
  assert.deepEqual(
    logs.filter((line) => line.event === 'schedule.too_late'),
    [
      {
        event: 'schedule.too_late',
        schedule: 'weekly',
        period: '2027-01-04',
      },
      {
        event: 'schedule.too_late',
        schedule: 'monthly',
        period: '2027-01-01',
      },
    ],
  );
});

test('it tries again while Redis is away', async () => {
  const { added, caught } = setup({ now: '2027-01-04T09:00:00', failures: 2 });
  await caught.ready;
  assert.equal(added.length, 3);
});
