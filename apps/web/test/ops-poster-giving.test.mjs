import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  givingLandingHead,
  givingOrgRow,
  givingQueueHi,
  givingQueueOpened,
  givingQueueRow,
  givingStatusTag,
  givingStatusWord,
  opsPosterRedesigned,
  opsSceneFor,
  orgAskStale,
  verifyAskStale,
} from '../src/lib/ops-poster.ts';
import {
  defaultRouteCheck,
  GIVING_LIMIT_FIELDS,
  givingFeesCheck,
  givingLimitsCheck,
  givingSettingsCheck,
  limitDefaults,
} from '../src/lib/giving/ops-giving-checks.ts';

// The admin Giving in the poster style (plan 2026-12-14-ops-poster-giving): its routes, scene and
// words, and today's checks lifted out of the pages so both versions run the same ones.

test('every Giving page is drawn, an organisation’s page too, on the lilac scene', () => {
  for (const path of [
    '/ops/giving',
    '/ops/giving/',
    '/ops/giving/verifications',
    '/ops/giving/gifts',
    '/ops/giving/settings',
    '/ops/giving/fees',
    '/ops/giving/limits',
    '/ops/giving/pro-price',
    '/ops/giving/organisations/5b0c3a1e-0000-4000-8000-000000000001',
  ]) {
    assert.equal(opsPosterRedesigned(path), true, path);
    assert.equal(opsSceneFor(path), 'lilac', path);
  }
  // Nothing deeper than an organisation's page, and no other route by accident.
  assert.equal(opsPosterRedesigned('/ops/giving/organisations'), false);
  assert.equal(opsPosterRedesigned('/ops/giving/organisations/a/b'), false);
  assert.equal(opsPosterRedesigned('/ops/giving/nothing'), false);
  assert.equal(opsPosterRedesigned('/ops/changelog/12'), false);
});

test('an organisation as the table writes it: today’s filter words for its status', () => {
  const row = {
    name: 'Grace Assembly',
    slug: 'grace-assembly',
    status: 'pending',
    plan: 'pro',
    createdAt: '2026-12-03T10:00:00.000Z',
  };
  assert.deepEqual(givingOrgRow(row), {
    name: 'Grace Assembly',
    address: '/give/grace-assembly',
    plan: 'Giving Pro',
    status: 'Waiting',
    since: '3 Dec',
  });
  assert.equal(givingOrgRow({ ...row, plan: 'free' }).plan, 'Free');
  assert.equal(givingOrgRow({ ...row, status: 'verified' }).status, 'Verified');
  assert.equal(givingOrgRow({ ...row, status: 'suspended' }).status, 'Paused');
});

test('an organisation’s giant word is its filter word, with a full stop', () => {
  assert.equal(givingStatusTag('pending'), 'Waiting');
  assert.equal(givingStatusWord('pending'), 'Waiting.');
  assert.equal(givingStatusWord('verified'), 'Verified.');
  assert.equal(givingStatusWord('suspended'), 'Paused.');
});

test('the queue’s voice line is the filter’s own words, and a row says when it was sent', () => {
  assert.equal(givingQueueHi('submitted'), 'Sent, waiting for staff:');
  assert.equal(givingQueueHi('more_needed'), 'Waiting on the organisation:');
  const row = {
    name: 'Hope Chapel',
    slug: 'hope',
    submittedAt: '2026-12-11T23:30:00.000Z',
  };
  // The Lagos day: 00:30 on the 12th.
  assert.deepEqual(givingQueueRow(row), {
    name: 'Hope Chapel',
    address: '/give/hope',
    sent: '12 Dec',
  });
  assert.equal(givingQueueRow({ ...row, submittedAt: null }).sent, '—');
});

test('a verify confirm closes when a re-read shows its row gone, changed or the read failed', () => {
  const held = { verificationId: 'v1', state: 'submitted' };
  const rows = [{ verificationId: 'v1', state: 'submitted' }];
  assert.equal(verifyAskStale(held, false, rows), false);
  assert.equal(verifyAskStale(held, true, rows), true);
  assert.equal(verifyAskStale(held, false, null), true);
  assert.equal(verifyAskStale(held, false, []), true);
  assert.equal(
    verifyAskStale(held, false, [
      { verificationId: 'v1', state: 'more_needed' },
    ]),
    true,
  );
  assert.equal(
    verifyAskStale(held, false, [
      {
        verificationId: 'v1',
        state: 'submitted',
        changed: { status: 'verified', state: 'approved' },
      },
    ]),
    true,
  );
});

test('an organisation’s confirm closes when a re-read shows it changed or the read failed', () => {
  const held = { status: 'pending', state: 'submitted' };
  const org = { status: 'pending', verification: { state: 'submitted' } };
  assert.equal(orgAskStale(held, false, org), false);
  assert.equal(orgAskStale(held, true, org), true);
  assert.equal(orgAskStale(held, false, null), true);
  assert.equal(orgAskStale(held, false, { ...org, status: 'verified' }), true);
  assert.equal(
    orgAskStale(held, false, {
      ...org,
      verification: { state: 'more_needed' },
    }),
    true,
  );
  // No verification is "not started", as today's page reads it.
  assert.equal(
    orgAskStale({ status: 'verified', state: 'not_started' }, false, {
      status: 'verified',
      verification: null,
    }),
    false,
  );
});

const FEES = {
  current: { freeBps: 500, proBps: 300 },
  limits: { minBps: 150, maxBps: 1000 },
};
const WHY = 'Agreed with the owner today';

test('the Giving fee change: today’s checks, in today’s order and words', () => {
  const check = (free, pro, reason = WHY) =>
    givingFeesCheck({ free, pro, reason }, FEES);
  assert.deepEqual(check('x', '3'), {
    error:
      'Write each fee as a percentage from 1.5% to 10%, for example 5 or 4.5.',
  });
  assert.deepEqual(check('11', '3'), {
    error: 'Each fee must be from 1.5% to 10%.',
  });
  assert.deepEqual(check('1', '1'), {
    error: 'Each fee must be from 1.5% to 10%.',
  });
  assert.deepEqual(check('4', '4.5'), {
    error: 'Pro’s fee can’t be higher than Free’s.',
  });
  assert.deepEqual(check('5', '3'), {
    error: 'Choose fees different from the ones in use now.',
  });
  assert.deepEqual(check('4.5', '3', ' short '), {
    error: 'Please write a reason of at least 10 characters.',
  });
  // Today's request body: basis points as strings, the reason trimmed.
  assert.deepEqual(check('4.5', '2.5', `  ${WHY}  `), {
    body: { freeBps: '450', proBps: '250', reason: WHY },
  });
});

test('the Giving limits: today’s four fields, whole naira to kobo, hours as a number', () => {
  assert.deepEqual(
    GIVING_LIMIT_FIELDS.map((field) => field.name),
    [
      'dailyLimitMinor',
      'firstWithdrawalCapMinor',
      'allowanceMinor',
      'delayHours',
    ],
  );
  const values = {
    dailyLimitMinor: '₦2,000,000',
    firstWithdrawalCapMinor: '50000',
    allowanceMinor: '0',
    delayHours: '24',
    reason: `  ${WHY} `,
  };
  assert.deepEqual(givingLimitsCheck(values), {
    body: {
      dailyLimitMinor: '200000000',
      firstWithdrawalCapMinor: '5000000',
      // Today's body, kept as it is: "0" naira is sent as '000', which the server's /^(0|[1-9]…)$/
      // refuses. Flagged to the owner in the PR; not changed here (presentation only).
      allowanceMinor: '000',
      delayHours: 24,
      reason: WHY,
    },
  });
  assert.deepEqual(givingLimitsCheck({ ...values, allowanceMinor: '1.5' }), {
    error: 'Allowance with no wait (₦): write a whole amount in naira.',
  });
  assert.deepEqual(givingLimitsCheck({ ...values, delayHours: '1000' }), {
    error: 'Release wait (hours): write a whole number.',
  });
  assert.deepEqual(givingLimitsCheck({ ...values, reason: 'too short' }), {
    error: 'Please write a reason of at least 10 characters.',
  });
  // The boxes start with the limits in force, in whole naira.
  assert.deepEqual(
    limitDefaults({
      dailyLimitMinor: '500000000',
      firstWithdrawalCapMinor: '5000000',
      allowanceMinor: '0',
      delayHours: 48,
    }),
    {
      dailyLimitMinor: '5000000',
      firstWithdrawalCapMinor: '50000',
      allowanceMinor: '0',
      delayHours: '48',
    },
  );
});

const SETTINGS = {
  current: { graceDays: 7, maxGiftMinor: null },
  minGiftMinor: '10000',
  graceDaysMin: 1,
  graceDaysMax: 60,
};

test('the Giving settings: today’s checks and body', () => {
  const check = (graceDays, maxGift, reason = WHY) =>
    givingSettingsCheck({ graceDays, maxGift, reason }, SETTINGS);
  assert.deepEqual(check('0', ''), {
    error: 'Grace: write a whole number of days from 1 to 60.',
  });
  assert.deepEqual(check('7.5', ''), {
    error: 'Grace: write a whole number of days from 1 to 60.',
  });
  assert.deepEqual(check('7', '0'), {
    error:
      'Largest gift: write a whole amount in naira, or leave it empty for none.',
  });
  assert.deepEqual(check('7', '50'), {
    error: 'Largest gift: it can’t be below the smallest gift anyone can give.',
  });
  assert.deepEqual(check('7', ''), {
    error: 'Nothing to save: these are the settings in force.',
  });
  assert.deepEqual(check('14', '', 'short'), {
    error: 'Please write a reason of at least 10 characters.',
  });
  assert.deepEqual(check(' 14 ', '₦1,000,000', ` ${WHY} `), {
    body: { graceDays: 14, maxGiftMinor: '100000000', reason: WHY },
  });
  assert.deepEqual(check('7', '100'), {
    body: { graceDays: 7, maxGiftMinor: '10000', reason: WHY },
  });
});

test('the default route: today’s checks and body', () => {
  assert.deepEqual(defaultRouteCheck('collect', 'collect', WHY), {
    error: 'Nothing to save: this is the default in force.',
  });
  assert.deepEqual(defaultRouteCheck('direct', 'collect', '   '), {
    error: 'Please write a reason.',
  });
  assert.deepEqual(defaultRouteCheck('direct', 'collect', ' x '), {
    body: { route: 'direct', reason: 'x' },
  });
});

test('the landing’s giant counts what its words say: sent and waiting for staff, as Verifications', () => {
  const overview = { pending: 5, verified: 3, suspended: 1, waiting: 2 };
  assert.deepEqual(givingLandingHead(overview), {
    hi: givingQueueHi('submitted'),
    count: 2,
  });
  assert.deepEqual(givingLandingHead(null), {
    hi: 'Sent, waiting for staff:',
    count: null,
  });
});

test('a queue row’s sheet closes when the list failed to read, but never mid-send', () => {
  const rows = [{ verificationId: 'v1' }, { verificationId: 'v2' }];
  const base = { rows, openedId: 'v2', failed: false, busy: false };
  assert.equal(givingQueueOpened(base), rows[1]);
  assert.equal(givingQueueOpened({ ...base, openedId: null }), null);
  assert.equal(givingQueueOpened({ ...base, openedId: 'gone' }), null);
  assert.equal(givingQueueOpened({ ...base, rows: null }), null);
  // A failed re-read: nothing live against a list that failed.
  assert.equal(givingQueueOpened({ ...base, failed: true }), null);
  // Mid-send the sheet stays (its answer is said in it); it closes once the send is back.
  assert.equal(
    givingQueueOpened({ ...base, failed: true, busy: true }),
    rows[1],
  );
});
