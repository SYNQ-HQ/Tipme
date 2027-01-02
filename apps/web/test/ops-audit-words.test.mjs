import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { auditWords, fallback, words } from '../src/lib/ops-audit-words.ts';

// The same encoding as withAuditChange in packages/database/src/operations/staff.ts.
const withChange = (reason, change) =>
  `${reason} [change: ${JSON.stringify(change)}]`;

const A = '0b1e4d6a-1111-4c2d-8e3f-00000000a1b2';
const B = '0b1e4d6a-2222-4c2d-8e3f-00000000c3d4';
const WHY = 'Turning it on for the pilot group';

const detail = (action, change, subjectId = 'x') =>
  auditWords({ action, subjectId, reason: withChange(WHY, change) });

const noJson = (text) => {
  assert.ok(!/[{}"]/.test(text), `raw JSON in: ${text}`);
  assert.ok(!/\[change:/.test(text), `marker in: ${text}`);
};

// Every action that writes a change record today, with the shape it writes, and the words staff see.
const CASES = [
  [
    'feature_switch.set',
    'page_studio',
    { from: false, to: true, approvedBy: B },
    'Switch page_studio: off → on; approved by staff …00c3d4',
  ],
  [
    'feature_switch.set',
    'live',
    { from: null, to: false, approvedBy: null },
    'Switch live: not set → off',
  ],
  [
    'dashboard_trial.added',
    A,
    { from: null, to: 'old' },
    'Dashboard trial: old group',
  ],
  [
    'dashboard_trial.moved',
    A,
    { from: 'old', to: 'new' },
    'Dashboard trial: old group → new group',
  ],
  [
    'dashboard_trial.removed',
    A,
    { from: 'new', to: null },
    'Dashboard trial: new group → out of it',
  ],
  [
    'display_setting.set',
    'pro_badge',
    { from: 'unset', to: 'shown' },
    'Setting pro_badge: unset → shown',
  ],
  [
    'pro.price_changed',
    'p',
    { from: '250000', to: '500000', approvedBy: B },
    'Pro price: ₦2,500 → ₦5,000 a month; approved by staff …00c3d4',
  ],
  [
    'plan_fees.changed',
    'plan_fee_rates',
    {
      from: { freeBps: '700', proBps: '500' },
      to: { freeBps: '500', proBps: '300' },
      approvedBy: B,
    },
    'TipMe’s fee per plan: Free 7%, Pro 5% → Free 5%, Pro 3%; approved by staff …00c3d4',
  ],
  [
    'card_costs.changed',
    'card_cost_settings',
    {
      from: { rateBps: '200', fixedMinor: '4500', marginMinor: '1500' },
      to: { rateBps: '250', fixedMinor: '4550', marginMinor: '2000' },
      approvedBy: null,
    },
    'Card cost: 2% + ₦45, margin ₦15 → 2.5% + ₦45.50, margin ₦20',
  ],
  [
    'collect_settings.changed',
    'c',
    {
      from: { capMinor: '5000000', capDays: 30, reminderDays: [7, 21, 28] },
      to: { capMinor: '10000000', capDays: 30, reminderDays: [7, 14, 28] },
      approvedBy: B,
    },
    'You collect limits: holding cap ₦50,000 → ₦100,000, reminders days 7, 21, 28 → days 7, 14, 28; approved by staff …00c3d4',
  ],
  [
    'collect_transfers.paused',
    'c',
    { from: false, to: true, approvedBy: null },
    'You collect transfers paused',
  ],
  [
    'collect_transfers.resumed',
    'c',
    { from: true, to: false, approvedBy: B },
    'You collect transfers resumed; approved by staff …00c3d4',
  ],
  [
    'business_pro.price_changed',
    'p',
    { from: null, to: '700000', approvedBy: null },
    'Business Pro price: not set → ₦7,000 a month',
  ],
  [
    'business.daily_limit_changed',
    A,
    { from: '200000000', to: '500000000', approvedBy: B },
    'Daily withdrawal limit for business …00a1b2: ₦2,000,000 → ₦5,000,000; approved by staff …00c3d4',
  ],
  [
    'giving_pro.price_changed',
    'p',
    { from: null, to: '700000', approvedBy: null },
    'Giving Pro price: not set → ₦7,000 a month',
  ],
  [
    'giving_fees.changed',
    'g',
    {
      from: { freeBps: '300', proBps: '250' },
      to: { freeBps: '400', proBps: '300' },
      approvedBy: B,
    },
    'Giving fees: Free 3%, Pro 2.5% → Free 4%, Pro 3%; approved by staff …00c3d4',
  ],
  [
    'giving_fee.set',
    A,
    { from: null, to: '400', approvedBy: null },
    'Giving fee for organisation …00a1b2: the Giving rate → 4%',
  ],
  [
    'giving_fee.set',
    A,
    { from: '450', to: null, approvedBy: B },
    'Giving fee for organisation …00a1b2: 4.5% → the Giving rate; approved by staff …00c3d4',
  ],
  [
    'giving_limits.changed',
    'l',
    {
      from: {
        dailyLimitMinor: '200000000',
        firstWithdrawalCapMinor: '50000000',
        allowanceMinor: '20000000',
        delayHours: 24,
      },
      to: {
        dailyLimitMinor: '200000000',
        firstWithdrawalCapMinor: '50000000',
        allowanceMinor: '10000000',
        delayHours: 48,
      },
      approvedBy: B,
    },
    'Giving limits: no-wait allowance ₦200,000 → ₦100,000, wait 24 h → 48 h; approved by staff …00c3d4',
  ],
  [
    'username.released',
    'amaka',
    { takeBackId: A },
    'Was held for take-back …00a1b2',
  ],
  [
    'username.handover_link_created',
    'mtn',
    { reservationId: A, linkId: B, expiresAt: '2026-12-02T10:00:00.000Z' },
    'Claim link …00c3d4 for reservation …00a1b2, until 2 December 2026',
  ],
  [
    'username.handover_link_created',
    'mtn',
    {
      reservationId: A,
      linkId: B,
      expiresAt: '2026-12-02T10:00:00.000Z',
      replacedLinkId: A,
    },
    'Claim link …00c3d4 for reservation …00a1b2, until 2 December 2026; replaced link …00a1b2',
  ],
  [
    'username.account_lookup',
    '12 characters',
    { by: 'email', found: [A] },
    'Looked up by email; found account …00a1b2',
  ],
  [
    'username.account_lookup',
    '5 characters',
    { by: 'username', found: [] },
    'Looked up by username; found nobody',
  ],
  [
    'username.handover_link_cancelled',
    'mtn',
    {
      reservationId: A,
      linkId: B,
      makerId: A,
      triggeredBy: B,
      trigger: 'staff.role_updated',
    },
    'Claim link …00c3d4 for reservation …00a1b2; ended automatically after a role edit by staff …00c3d4',
  ],
  [
    'username.handover_link_cancelled',
    'mtn',
    { reservationId: A, linkId: B },
    'Claim link …00c3d4 for reservation …00a1b2',
  ],
  [
    'username.claimed_via_link',
    'mtn',
    {
      reservationId: A,
      linkId: B,
      linkCreatedBy: B,
      profileId: A,
      previous: 'kemi',
    },
    'Claimed through link …00c3d4 (reservation …00a1b2) by page …00a1b2, which was @kemi; link made by staff …00c3d4',
  ],
  [
    'username.claimed_via_link',
    'mtn',
    {
      reservationId: A,
      linkId: B,
      linkCreatedBy: B,
      profileId: A,
      previous: null,
    },
    'Claimed through link …00c3d4 (reservation …00a1b2) by page …00a1b2, a new page; link made by staff …00c3d4',
  ],
  [
    'username.assigned',
    'mtn',
    {
      reservationId: A,
      userId: B,
      profileId: A,
      previous: 'kemi',
      cancelledLinkId: B,
    },
    'Given to page …00a1b2, which was @kemi (reservation …00a1b2); cancelled link …00c3d4',
  ],
  [
    'username.assigned',
    'mtn',
    { reservationId: A, userId: B, profileId: A, previous: null },
    'Given to page …00a1b2, a new page (reservation …00a1b2)',
  ],
  [
    'username.free_change_used',
    'p',
    { takeBackId: A, from: 'old', to: 'new' },
    'Free change @old → @new (take-back …00a1b2)',
  ],
  [
    'username.take_back_started',
    'amaka',
    {
      takeBackId: A,
      requestedBy: A,
      approvedBy: B,
      category: 'trademark',
      noticeDays: 14,
      kind: 'current',
      profileId: B,
    },
    'Take-back …00a1b2 of a current name; category: trademark; 14 days’ notice; page …00c3d4; asked by staff …00a1b2; approved by staff …00c3d4',
  ],
  [
    'username.take_back_cancelled',
    'amaka',
    { takeBackId: A, stateBefore: 'notice_sent' },
    'Take-back …00a1b2, which was notice sent',
  ],
  [
    'username.take_back_done',
    'amaka',
    {
      takeBackId: A,
      outcome: 'user_chose',
      newHandle: 'amaka2',
      noticedVia: 'email',
    },
    'Take-back …00a1b2: user chose; new name @amaka2; notice seen by email',
  ],
  [
    'username.take_back_noticed',
    'amaka',
    { takeBackId: A, via: 'banner' },
    'Take-back …00a1b2: notice seen by banner',
  ],
  [
    'announcement.created',
    'a',
    { revision: 1, audience: 'everyone' },
    'Revision 1, for everyone',
  ],
  [
    'announcement.edited',
    'a',
    { revision: 3, fields: ['subject', 'bodyText'] },
    'Revision 3; changed subject, body text',
  ],
  ['announcement.test_sent', 'a', { revision: 2 }, 'Test of revision 2'],
  [
    'announcement.cancelled',
    'a',
    { was: 'sending', queued: 40, recipients: 100 },
    'Was sending; 40 of 100 emails queued',
  ],
  [
    'announcement.send_started',
    'a',
    {
      revision: 2,
      audience: 'pro_members',
      recipients: 100,
      askedBy: A,
      approvedBy: B,
    },
    'Revision 2 to pro members, 100 people; asked by staff …00a1b2; approved by staff …00c3d4',
  ],
  [
    'announcement.sent',
    'a',
    { queued: 100, recipients: 100 },
    '100 of 100 emails queued',
  ],
  [
    'role.created',
    'r',
    { name: 'Support', permissions: ['people.view', 'issues.view'] },
    'Role “Support” with people.view, issues.view',
  ],
  [
    'role.updated',
    'r',
    {
      added: ['audit.view'],
      removed: [],
      name: { from: 'Support', to: 'Help' },
      description: { from: 'a', to: 'b' },
    },
    'added: audit.view; name: “Support” → “Help”; description changed',
  ],
  ['role.updated', 'r', { added: [], removed: [] }, 'No change to permissions'],
  [
    'role.deleted',
    'r',
    { name: 'Old', permissions: [] },
    'Role “Old”, which had no permissions',
  ],
  [
    'staff.access_changed',
    'u',
    {
      added: ['audit.view'],
      removed: ['refunds.run'],
      clearedAdditions: [],
      clearedRemovals: ['pro.price'],
    },
    'added: audit.view; removed: refunds.run; cleared removals: pro.price',
  ],
  [
    'staff.role_changed',
    'u',
    {
      from: { id: 'support', name: 'Support' },
      to: { id: 'finance', name: 'Finance' },
      gains: ['refunds.run'],
      losses: [],
    },
    'Role: Support → Finance; gains: refunds.run',
  ],
  [
    'staff.added',
    'u',
    {
      role: { id: 'support', name: 'Support' },
      permissions: ['people.view'],
      email: 'a•••@example.com',
      account: 'new',
      restored: false,
      recoveriesCancelled: 0,
      delivery: 'queued',
    },
    'Role Support; new account a•••@example.com; invitation queued',
  ],
  [
    'staff.invitation_resent',
    'u',
    { linkSentTo: 'a•••@example.com', delivery: 'suppressed' },
    'Link sent to a•••@example.com (suppressed)',
  ],
  [
    'staff.removed',
    'u',
    { role: { id: 'support', name: 'Support' }, losses: ['people.view'] },
    'Role Support; loses: people.view',
  ],
  [
    'staff.authenticator_reset',
    'u',
    {
      authenticatorRemoved: true,
      linkSentTo: 'a•••@example.com',
      delivery: 'queued',
    },
    'Authenticator removed; link sent to a•••@example.com (queued)',
  ],
  [
    'staff.invitation_declined',
    'u',
    {
      via: 'declined',
      role: { id: 'support', name: 'Support' },
      clearedAdditions: [],
      clearedRemovals: [],
    },
    'They declined; role Support',
  ],
  [
    'staff.owner_granted',
    'u',
    { from: null, to: 'owner', restored: false },
    'Role: none → owner',
  ],
  [
    'staff.release_check_granted',
    'u',
    { from: 'support', to: 'release_check', restored: true },
    'Role: support → release check; restored after removal',
  ],
  [
    'account.recovery_refused_staff',
    'u',
    { newEmail: 'n•••@example.com' },
    'Recovery to n•••@example.com refused',
  ],
  [
    'account.recovery_developer_off',
    'u',
    { keys: 3, webhooks: 1, connections: 2, appSecrets: 1, appWebhooks: 0 },
    'Live keys switched off: 3; live webhooks: 1; connected apps: 2; own apps’ secrets: 1; own apps’ live webhooks: 0',
  ],
  [
    'account.email_set_by_script',
    'u',
    {
      from: 'o•••@example.com',
      to: 'n•••@example.com',
      staff: false,
      oldAddressNotified: true,
    },
    'Email o•••@example.com → n•••@example.com; staff account: no; old address told: yes',
  ],
  [
    'changelog.edited',
    '42',
    { number: 42, revision: 2, fields: ['staffText', 'audience'] },
    '#42 revision 2; changed staff text, audience',
  ],
  [
    'changelog.approved',
    '42',
    {
      number: 42,
      revision: 2,
      audience: 'everyone',
      restored: true,
      askedBy: A,
    },
    '#42 revision 2 for everyone; shown again; asked by staff …00a1b2',
  ],
  ['changelog.withdrawn', '42', { number: 42, revision: 2 }, '#42 revision 2'],
  [
    'username.free_change_used',
    'p',
    { resetId: A, from: 'old', to: 'new' },
    'Free change @old → @new (after an account reset)',
  ],
  [
    'account_reset.requested',
    'p',
    {
      resetId: A,
      expiresAt: '2026-12-04T10:00:00.000Z',
      paymentSetup: 'clear',
    },
    'Link valid until 4 December 2026; payment setup that was never used will be cleared',
  ],
  [
    'account_reset.requested',
    'p',
    {
      resetId: A,
      expiresAt: '2026-12-04T10:00:00.000Z',
      paymentSetup: 'keep',
    },
    'Link valid until 4 December 2026; payment setup will be kept, as it has received money',
  ],
  [
    'account_reset.cancelled',
    'p',
    { resetId: A },
    'Cancelled before the account owner answered',
  ],
  [
    'account_reset.cancelled',
    'p',
    { resetId: A, trigger: 'email_changed' },
    'Ended automatically: the account’s email changed',
  ],
  [
    'account_reset.cancelled',
    'p',
    { resetId: A, trigger: 'account_deleted' },
    'Ended automatically: the account was deleted',
  ],
  [
    'account_reset.cancelled',
    'p',
    { resetId: A, trigger: 'page_suspended' },
    'Ended automatically: the page was paused',
  ],
  [
    'account_reset.cancelled',
    'p',
    {
      resetId: A,
      trigger: 'staff_access',
      staffChange: 'staff.role_changed',
      requestedBy: A,
      triggeredBy: B,
    },
    'Ended automatically: staff …00a1b2, who asked, lost access after a role move by staff …00c3d4',
  ],
  [
    'account_reset.cancelled',
    'p',
    { resetId: A, trigger: 'something_new' },
    'Ended automatically: something new',
  ],
  [
    'account_reset.declined',
    'p',
    { resetId: A },
    'They declined, so the page was left as it is',
  ],
  [
    'account_reset.completed',
    'p',
    {
      resetId: A,
      paymentSetup: 'clear',
      archivedAccountIds: [A, B],
      replacedDestinationIds: [A],
    },
    'The page started again; payment setup that was never used was cleared; 2 payment accounts archived; 1 saved bank replaced',
  ],
  [
    'account_reset.completed',
    'p',
    {
      resetId: A,
      paymentSetup: 'keep',
      archivedAccountIds: [],
      replacedDestinationIds: [],
    },
    'The page started again; payment setup was kept, as it has received money',
  ],
  // Public API step 10: staff revoke a key (O2) and change a developer limit (O3).
  [
    'api_key.staff_revoke',
    A,
    { reason: 'leaked' },
    'Revoked API key …00a1b2: it leaked',
  ],
  [
    'api_key.staff_revoke',
    A,
    { reason: 'abuse' },
    'Revoked API key …00a1b2: abuse',
  ],
  [
    'developer_limits.changed',
    'free:requests_per_minute',
    { from: 60, to: 120, approvedBy: B },
    'Free calls a minute (live): 60 → 120; approved by staff …00c3d4',
  ],
  [
    'developer_limits.changed',
    'business_pro:live_secret_keys',
    { from: 5, to: 2, approvedBy: null },
    'Business Pro live secret keys: 5 → 2',
  ],
  // Tips from abroad: the settings for tips in dollars, in cents.
  [
    'dollar_tips.changed',
    A,
    {
      from: null,
      to: {
        cardRateBps: '650',
        cardFixedMinor: '43',
        minMinor: '500',
        cushionBps: '0',
      },
      approvedBy: B,
    },
    'Tips in dollars: not set → card cost 6.5% + $0.43, smallest tip $5.00, 0% off the rate; approved by staff …00c3d4',
  ],
  // Public API step 9: the app fee cap (F8) and an app's custom TipMe rate (F9).
  [
    'app_fee_cap.changed',
    A,
    {
      from: null,
      to: { capBps: '1000', processingPayer: 'app' },
      approvedBy: B,
    },
    'App fee cap: not set → 10%, the app pays processing; approved by staff …00c3d4',
  ],
  [
    'app_fee_cap.changed',
    A,
    {
      from: { capBps: '1000', processingPayer: 'app' },
      to: { capBps: '750', processingPayer: 'tipme' },
      approvedBy: null,
    },
    'App fee cap: 10%, the app pays processing → 7.5%, TipMe pays processing',
  ],
  [
    'developer_app_rate.changed',
    A,
    {
      from: { bps: null, agreement: null },
      to: { bps: '300', agreement: 'Signed 20 Dec' },
      approvedBy: B,
    },
    'TipMe rate for app …00a1b2: the plan’s rate → 3%; approved by staff …00c3d4',
  ],
  [
    'developer_app_rate.changed',
    A,
    {
      from: { bps: '300', agreement: 'Signed 20 Dec' },
      to: { bps: null, agreement: null },
      approvedBy: null,
    },
    'TipMe rate for app …00a1b2: 3% → the plan’s rate',
  ],
  // Approved default 9: the record that the app fees sandbox test passed, with its note.
  [
    'app_fee_sandbox.passed',
    A,
    { to: { note: 'All steps passed.' }, approvedBy: B },
    'App fees sandbox test recorded as passed (“All steps passed.”); approved by staff …00c3d4',
  ],
  // Moving an older account to You collect (board batch 50, 1 Jan 2027): what it was, never a list of ids.
  [
    'collect_move.offered',
    A,
    { moveId: B, lastDay: '2027-01-15' },
    'Offered a move to You collect, until 15 January 2027',
  ],
  [
    'collect_move.withdrawn',
    A,
    { moveId: B },
    'Took back the offer of a move to You collect',
  ],
  [
    'collect_move.accepted',
    A,
    { moveId: B, archivedAccountIds: [A], replacedDestinationIds: [] },
    'Moved to You collect by adding their bank',
  ],
];

const SUMMARY = 'Refund ₦5,000 on Pro payment …9f3e21';
const step = (extra) => ({
  action: 'pro.refund',
  summary: SUMMARY,
  requestedBy: A,
  ...extra,
});
const SERIOUS = [
  [
    'serious_action.requested',
    step({ approvedBy: null }),
    `Asked for approval: ${SUMMARY}`,
  ],
  [
    'serious_action.repeated',
    { action: 'pro.refund', summary: SUMMARY, requestedBy: A, alsoAskedBy: B },
    `Asked again: ${SUMMARY}; first asked by staff …00a1b2`,
  ],
  [
    'serious_action.ran_alone',
    step({ approvedBy: null, aloneReason: 'no_second_person', note: 'x' }),
    `Ran without a second person (none was available): ${SUMMARY}`,
  ],
  // Staging only: the person who asked approved it.
  [
    'serious_action.self_approved',
    step({ approvedBy: null, aloneReason: 'test_copy', note: 'x' }),
    `Approved their own request, on staging: ${SUMMARY}`,
  ],
  [
    'serious_action.approved',
    step({ approvedBy: B }),
    `Approved: ${SUMMARY}; asked by staff …00a1b2; approved by staff …00c3d4`,
  ],
  [
    'serious_action.ran',
    step({ approvedBy: B }),
    `Ran: ${SUMMARY}; asked by staff …00a1b2; approved by staff …00c3d4`,
  ],
  [
    'serious_action.rejected',
    step({ rejectedBy: B }),
    `Rejected: ${SUMMARY}; asked by staff …00a1b2; rejected by staff …00c3d4`,
  ],
  [
    'serious_action.cancelled',
    step({}),
    `Cancelled: ${SUMMARY}; asked by staff …00a1b2`,
  ],
  [
    'serious_action.expired',
    step({}),
    `Expired: ${SUMMARY}; asked by staff …00a1b2`,
  ],
  [
    'serious_action.stale',
    step({ approvedBy: B, why: 'facts_changed', detail: 'The balance moved' }),
    `It did not run: the facts changed after it was asked. Look again, and ask again if it’s still needed. ${SUMMARY}; The balance moved; asked by staff …00a1b2`,
  ],
];

for (const [action, subject, change, expected] of CASES)
  test(`${action} reads as words`, () => {
    const result = detail(action, change, subject);
    assert.equal(result.reason, WHY);
    assert.equal(result.detail, expected);
    noJson(result.detail);
  });

for (const [action, change, expected] of SERIOUS)
  test(`${action} reads as words, led by the summary`, () => {
    const result = detail(action, change, A);
    assert.equal(result.detail, expected);
    noJson(result.detail);
  });

test('an unknown shape falls back to a name: value list, never JSON', () => {
  const result = detail('something.new', {
    countBefore: 3,
    nested: { from: 'a', to: 'b' },
    tags: ['x', 'y'],
    flag: true,
    owner: A,
    missing: null,
    deep: { level: { name: 'Inner' }, other: 1 },
  });
  assert.equal(
    result.detail,
    'count before: 3; nested: a → b; tags: x, y; flag: yes; owner: …00a1b2; missing: none; deep: level: Inner; other: 1',
  );
  noJson(result.detail);
});

test('the fallback never shows a secret-looking field', () => {
  const text = fallback({
    token: 'tok_live_abc',
    apiKey: 'k',
    secret: 's',
    codeSha256: 'h',
    password: 'p',
    sessionId: 'z',
    kept: 'fine',
  });
  assert.equal(text, 'kept: fine');
});

test('a known action with an unexpected shape still never shows JSON', () => {
  const result = detail('role.updated', {
    name: 'not an object',
    added: 'oops',
  });
  noJson(result.detail);
});

test('a reason with no change record is shown as written', () => {
  assert.deepEqual(
    auditWords({
      action: 'payout.held',
      subjectId: 'x',
      reason: 'Checked the bank [outcome: ok]',
    }),
    { reason: 'Checked the bank [outcome: ok]', detail: null },
  );
  assert.deepEqual(auditWords({ action: 'x', subjectId: null, reason: null }), {
    reason: null,
    detail: null,
  });
});

test('a broken record says so instead of showing it', () => {
  const result = auditWords({
    action: 'feature_switch.set',
    subjectId: 'x',
    reason: `${WHY} [change: {"from":tru]`,
  });
  assert.deepEqual(result, {
    reason: WHY,
    detail: 'Details could not be read',
  });
  // Cut short (no closing bracket), or several records run together: still never shown raw.
  for (const reason of [
    `${WHY} [change: {"from":false,"to":true`,
    `${WHY} [change:${JSON.stringify({ to: 'owner' }).repeat(3)}]`,
  ])
    assert.deepEqual(
      auditWords({ action: 'staff.owner_granted', subjectId: 'x', reason }),
      { reason: WHY, detail: 'Details could not be read' },
    );
});

test('the record is found with or without a space after the marker', () => {
  const result = auditWords({
    action: 'feature_switch.set',
    subjectId: 'page_studio',
    reason: `${WHY} [change:{"from":false,"to":true}]`,
  });
  assert.deepEqual(result, {
    reason: WHY,
    detail: 'Switch page_studio: off → on',
  });
});

test('a system entry with only a change record has no separate reason', () => {
  const result = auditWords({
    action: 'announcement.sent',
    subjectId: 'a',
    reason: withChange('Every email of the announcement is queued', {
      queued: 2,
      recipients: 2,
    }),
  });
  assert.equal(result.reason, 'Every email of the announcement is queued');
  assert.equal(result.detail, '2 of 2 emails queued');
});

test('words splits camelCase and snake_case', () => {
  assert.equal(words('clearedAdditions'), 'cleared additions');
  assert.equal(words('page_studio'), 'page studio');
});

test('every action that writes a change record has its own sentence', () => {
  // Reads the server's callers, so a new action with a change record fails here until it has words.
  const dir = new URL(
    '../../../packages/database/src/operations/',
    import.meta.url,
  );
  const covered = new Set([
    ...CASES.map((c) => c[0]),
    ...SERIOUS.map((c) => c[0]),
  ]);
  const found = new Set();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const code = readFileSync(new URL(name, dir), 'utf8');
    for (const call of code.split('recordAudit(').slice(1)) {
      const block = call.slice(0, call.indexOf('});') + 1);
      if (!block.includes('withAuditChange(')) continue;
      const from = block.indexOf('action:');
      const ends = ['permission:', 'subjectType:']
        .map((key) => block.indexOf(key, from))
        .filter((at) => at > 0);
      const head = block.slice(from, Math.min(...ends));
      for (const m of head.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) found.add(m[1]);
    }
    // Closing an approval records close.event, named where each close is asked for.
    for (const m of code.matchAll(/event: '(serious_action\.[a-z_]+)'/g))
      found.add(m[1]);
  }
  assert.ok(found.size >= 40, `found only ${found.size}`);
  assert.deepEqual([...found].filter((a) => !covered.has(a)).sort(), []);
});

// Referral links (spec 2026-12-08 §8, plan Task 9): the referral actions write a plain reason, no
// change record, so the log's Action column carries their words. Loaded inside each test so a
// missing export fails these tests alone.
const actionWordsOf = async () =>
  (await import('../src/lib/ops-audit-words.ts')).auditActionWords;

const REFERRAL_ACTIONS = [
  ['referral.brm_made', 'Made an account a BRM'],
  ['referral.brm_ended', 'Ended a BRM period'],
  ['referral.code_set', 'Gave an account a custom referral code'],
  ['referral.code_off', 'Switched a referral code off'],
  ['referral.flag_cleared', 'Cleared a referral flag'],
  ['referral.settings_changed', 'Changed when a referral qualifies'],
  ['referral.excluded', 'Excluded a referral from the counts'],
  ['referral.reassigned', 'Changed who a referral is credited to'],
  ['referral.exported', 'Downloaded a BRM’s referrals as a CSV'],
];

// Public API step 10 (review m9): the two key-leak actions that write a plain reason.
test('a GitHub revoke and a handled leak alert have words, naming the key or the alert', async () => {
  const auditActionWords = await actionWordsOf();
  assert.equal(
    auditActionWords({
      action: 'api_key.github_revoke',
      subjectId: 'key_abcdefghijklmnopqrstuvwx',
    }),
    'GitHub’s report revoked key …stuvwx',
  );
  assert.equal(
    auditActionWords({ action: 'api_key_alert.handled', subjectId: A }),
    'Marked leak alert …00a1b2 handled',
  );
});

for (const [action, expected] of REFERRAL_ACTIONS)
  test(`${action} has words in the Action column`, async () => {
    const auditActionWords = await actionWordsOf();
    assert.equal(auditActionWords({ action, subjectId: A }), expected);
  });

test('both referral switches are named by their label when set', async () => {
  const auditActionWords = await actionWordsOf();
  assert.equal(
    auditActionWords({ action: 'feature_switch.set', subjectId: 'referrals' }),
    'Set the “Referral links” switch',
  );
  assert.equal(
    auditActionWords({
      action: 'feature_switch.set',
      subjectId: 'referral_device_match',
    }),
    'Set the “Referral device matching” switch',
  );
  // And the change itself still reads as a sentence.
  assert.equal(
    detail('feature_switch.set', { from: false, to: true }, 'referrals').detail,
    'Switch referrals: off → on',
  );
});

test('an action with no words of its own has none, so the column shows its name alone', async () => {
  const auditActionWords = await actionWordsOf();
  assert.equal(auditActionWords({ action: 'payout.held', subjectId: A }), null);
  assert.equal(
    auditActionWords({ action: 'feature_switch.set', subjectId: 'no_such' }),
    null,
  );
});

test('every referral action the server records has words', async () => {
  const auditActionWords = await actionWordsOf();
  // Reads the server's callers, so a new referral action fails here until it has words.
  const found = new Set();
  for (const dir of [
    '../../../packages/database/src/operations/',
    '../../api/src/ops/',
  ]) {
    const base = new URL(dir, import.meta.url);
    for (const name of readdirSync(base).filter((n) => n.endsWith('.ts')))
      for (const m of readFileSync(new URL(name, base), 'utf8').matchAll(
        /action: '(referral\.[a-z_]+)'/g,
      ))
        found.add(m[1]);
  }
  assert.ok(found.size >= 9, `found only ${found.size}`);
  assert.deepEqual(
    [...found].filter((action) => !auditActionWords({ action, subjectId: A })),
    [],
  );
});

// Preview emails for the new dashboard (owner, 13 Dec 2026): a plain reason, no change record, and
// the entry's id as the subject (never the address), so the Action column says what happened.
for (const [action, expected] of [
  [
    'dashboard_preview.email_added',
    'Added a preview email for the new dashboard',
  ],
  [
    'dashboard_preview.email_removed',
    'Removed a preview email for the new dashboard',
  ],
  // The redesigned dashboard's side-by-side trial (25 Dec 2026).
  ['dashboard_trial.added', 'Added someone to the dashboard trial'],
  ['dashboard_trial.moved', 'Moved someone in the dashboard trial'],
  ['dashboard_trial.removed', 'Removed someone from the dashboard trial'],
])
  test(`${action} has words in the Action column`, async () => {
    const auditActionWords = await actionWordsOf();
    assert.equal(auditActionWords({ action, subjectId: A }), expected);
  });
