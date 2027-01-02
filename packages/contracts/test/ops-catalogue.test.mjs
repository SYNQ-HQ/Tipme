import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  GIVING_AUDIT_ACTIONS,
  GIVING_NOTIFICATION_KINDS,
  GIVING_ROUTE_AUDIT_ACTIONS,
  GIVING_ROUTE_ISSUE_KINDS,
  GIVING_ROUTE_NOTIFICATION_KINDS,
  GIVING_ROUTE_SERIOUS_ACTIONS,
  GIVING_SETTLEMENT_AUDIT_ACTIONS,
  GIVING_SETTLEMENT_ISSUE_KINDS,
  GIVING_SETTLEMENT_NOTIFICATION_KINDS,
  GIVING_SETTLEMENT_SERIOUS_ACTIONS,
  DEVELOPER_OPS_SERIOUS_ACTIONS,
  ISSUE_KINDS,
  OPS_CATALOGUE,
  OPS_PAGE_LOOKUP_PERMISSIONS,
  OPS_PERMISSIONS,
  OPS_PERMISSION_GROUPS,
  SERIOUS_ACTIONS,
  SERIOUS_ACTION_PERMISSIONS,
  SERIOUS_ACTION_WORDS,
  apiErrorCodes,
} from '../dist/index.js';

const opsDir = new URL('../../../apps/api/src/ops/', import.meta.url);

const BASE_GIVING_AUDIT_ACTIONS = [
  'category.add',
  'category.change',
  'category.archive',
  'category.delete',
  'branch.add',
  'branch.change',
  'branch.close',
  'branches.on',
  'branches.off',
  'admin.invite',
  'admin.join',
  'admin.remove',
  'profile.change',
  'verification.submit',
  'verification.decided',
  'plan.change',
  'export.csv',
  'export.report',
  'look.change',
  'settings.change',
];

test('every route names a permission in the catalogue', () => {
  let routes = 0;
  for (const file of readdirSync(opsDir).filter((f) => f.endsWith('.ts'))) {
    const source = readFileSync(new URL(file, opsDir), 'utf8');
    for (const [, name] of source.matchAll(/@OpsPermission\('([^']+)'\)/g)) {
      routes += 1;
      assert.ok(OPS_PERMISSIONS.includes(name), `${file}: ${name}`);
    }
  }
  assert.ok(routes > 40, 'the scan found the routes');
});

test('every catalogue entry has a description and group; money and private ones are sensitive', () => {
  assert.deepEqual(
    Object.keys(OPS_CATALOGUE).sort(),
    [...OPS_PERMISSIONS].sort(),
  );
  for (const [name, entry] of Object.entries(OPS_CATALOGUE)) {
    assert.ok(entry.description.length > 10, name);
    assert.ok(OPS_PERMISSION_GROUPS.includes(entry.group), name);
  }
  for (const name of [
    'audit.view',
    'payouts.resolve',
    'payments.repair',
    'fees.manage',
    'pages.plan',
    'private.view',
    'email.read',
    'email.export',
    'staff.manage',
    'usernames.manage',
  ]) {
    assert.equal(OPS_CATALOGUE[name].sensitive, true, name);
  }
});

// Account reset (plan 2026-11-27, Task 2; spec §6.3): staff start it from the person's page card, so
// holding it alone is enough to find a page.
test('accounts.reset is a sensitive people permission with a page card', () => {
  assert.deepEqual(OPS_CATALOGUE['accounts.reset'], {
    description:
      "Reset a person's page so they can start again, once they confirm by email",
    group: 'people',
    sensitive: true,
  });
  assert.ok(OPS_PAGE_LOOKUP_PERMISSIONS.includes('accounts.reset'));
});

// The reset's refusals (Task 2): new codes join the API's list; the reused ones were there already.
test('the account reset codes are API codes', () => {
  for (const code of [
    'PAYMENT_IN_PROGRESS',
    'PAYOUT_IN_PROGRESS',
    'SHARE_IN_PROGRESS',
    'PRO_PAYMENT_IN_PROGRESS',
    'WITHDRAWAL_HOLD',
    'PAYMENT_SETUP_IN_PROGRESS',
    'BANK_CHANGE_IN_PROGRESS',
    'RECOVERY_OPEN',
    'CANNOT_RESET_SELF',
    'ACCOUNT_CHANGED',
    'PAGE_NOT_SET_UP',
    'HAS_BALANCE',
    'PAGE_SUSPENDED',
    'EMAIL_VERIFICATION_REQUIRED',
    'PROFILE_NOT_FOUND',
    'FORBIDDEN',
  ])
    assert.ok(apiErrorCodes.includes(code), code);
});

// Reserving and releasing usernames is staff work on people (username reservation spec, section 4).
test('usernames.manage is a sensitive people permission', () => {
  assert.deepEqual(OPS_CATALOGUE['usernames.manage'], {
    description:
      'Reserve and release usernames, and ask to take one back from a page',
    group: 'people',
    sensitive: true,
  });
});

test('the serious actions are the agreed forty-one', () => {
  assert.equal(
    new Set(SERIOUS_ACTIONS).size,
    41 +
      GIVING_ROUTE_SERIOUS_ACTIONS.length +
      GIVING_SETTLEMENT_SERIOUS_ACTIONS.length +
      DEVELOPER_OPS_SERIOUS_ACTIONS.length +
      // Public API step 9: app_fee_cap.change, developer_app_rate.change and (approved default 9)
      // app_fee_sandbox.confirm.
      3 +
      // The business bank name check (27 Dec 2026): business_bank_name.approve.
      1 +
      // One business's daily withdrawal limit (28 Dec 2026): business.daily_limit.
      1 +
      // Tips from abroad (28 Dec 2026): dollar_tips.change.
      1 +
      // A new name for a business (1 Jan 2027): business.rename.
      1 +
      // Moving an older account to You collect (1 Jan 2027): collect.move.
      1,
  );
  // Fee waivers (spec 2026-11-23 §6) added `fee_waiver.set`; profit guards added `card_costs.change`.
  // TipMe Giving (Task 13): Giving Pro's price is changed as Business Pro's is.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['giving_pro_price.change'],
    'pro.price',
  );
  // TipMe Giving (Task 5): verifying an organisation needs giving.manage, a sensitive people permission.
  assert.equal(SERIOUS_ACTION_PERMISSIONS['giving.verify'], 'giving.manage');
  assert.deepEqual(OPS_CATALOGUE['giving.manage'], {
    description:
      'Verify, suspend and restore Giving organisations, with a reason',
    group: 'people',
    sensitive: true,
  });
  // You collect staff screens (plan Task 15): every money action there needs collect.manage.
  for (const name of [
    'collect_transfer.retry',
    'collect_transfer.record_paid',
    'collect_dispute.release_hold',
    'collect_dispute.evidence',
    'collect_same_bank.clear',
    'tip_refund.record_paid',
  ])
    assert.equal(SERIOUS_ACTION_PERMISSIONS[name], 'collect.manage', name);
  assert.equal(OPS_CATALOGUE['collect.manage'].sensitive, true);
  assert.equal(OPS_CATALOGUE['collect.view'].sensitive, false);
  // Task 10 fix round 2 (RI1): money a failed collect refund took back goes back, with a second person.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['tip_refund.return'],
    'payments.repair',
  );
  // You collect (plan Task 10, §6.1 case 3): TipMe absorbing what a refund can't take back.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['tip_refund.absorb_gap'],
    'payments.repair',
  );
  // You collect (plan Task 13): a verified name changes only through support, with a second person.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['collect_name.change'],
    'recoveries.manage',
  );
  // You collect (plan Task 12, spec §9, R11): its settings and staff's pause are money changes.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['collect_settings.change'],
    'fees.manage',
  );
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['collect_transfers.pause'],
    'payments.repair',
  );
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['collect_transfers.resume'],
    'payments.repair',
  );
  // Owner, 18 Nov 2026: TipMe's fee per plan is a money change, with a second person.
  assert.equal(SERIOUS_ACTION_PERMISSIONS['plan_fees.change'], 'fees.manage');
  // Owner, 14 Nov 2026: a staff tip refund (the tip minus TipMe's fee) needs a second person.
  assert.equal(SERIOUS_ACTION_PERMISSIONS['tip.refund'], 'payments.repair');
  // Owner-change lock (14 Nov 2026): only TipMe removes a business owner, with a second person.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['business.owner_remove'],
    'businesses.manage',
  );
  assert.equal(
    SERIOUS_ACTION_WORDS['business.owner_remove'],
    'Remove a business owner',
  );
  // Owner, 28 Dec 2026: more money can leave a business in a day, so a second person decides.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['business.daily_limit'],
    'businesses.manage',
  );
  // A verified business's name carries TipMe's word, so a new one is decided as verifying is.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['business.rename'],
    'businesses.manage',
  );
  // Business Pro, plan Task A5: its own price, decided like the personal one.
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['business_pro_price.change'],
    'pro.price',
  );
  // Paid Pro, plan Task 9 (ruling 6): a card refund needs a second person.
  assert.equal(SERIOUS_ACTION_PERMISSIONS['pro.refund'], 'payments.repair');
  assert.ok(SERIOUS_ACTIONS.includes('business.verify'));
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['business.verify'],
    'businesses.manage',
  );
  assert.ok(SERIOUS_ACTIONS.includes('tip.reverse'));
  assert.equal(SERIOUS_ACTION_PERMISSIONS['tip.reverse'], 'payments.repair');
  assert.ok(SERIOUS_ACTIONS.includes('staff.grant_owner'));
  assert.ok(SERIOUS_ACTIONS.includes('username.take_back'));
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['username.take_back'],
    'usernames.manage',
  );
  assert.equal(
    SERIOUS_ACTION_WORDS['username.take_back'],
    'Take a username back from a page',
  );
});

test('the runbook names every permission and serious action', () => {
  const runbook = readFileSync(
    new URL('../../../docs/runbooks/admin-roles.md', import.meta.url),
    'utf8',
  );
  for (const name of [...OPS_PERMISSIONS, ...SERIOUS_ACTIONS])
    assert.ok(runbook.includes(`\`${name}\``), `${name} is not in the runbook`);
  for (const rule of [
    /one person with a fresh code/,
    /Stopping takes no code/,
    /One admin alone/,
    /approves a regulatory/,
  ])
    assert.match(runbook, rule);
});

// Changelog plan (5 Nov 2026), Design §4.
test('changelog.edit is not sensitive; changelog.publish is, and names its serious action', () => {
  assert.deepEqual(OPS_CATALOGUE['changelog.edit'], {
    description: 'Edit changelog entries and ask for one to be shown to users',
    group: 'content',
    sensitive: false,
  });
  assert.deepEqual(OPS_CATALOGUE['changelog.publish'], {
    description: 'Approve what users read in What’s new',
    group: 'content',
    sensitive: true,
  });
  // 24 before; switches.manage (#216) and announcements.send (#213); collect.view and
  // collect.manage (You collect, Task 15); giving.manage (TipMe Giving, Task 5); accounts.reset
  // (account reset, Task 2); referrals.view and referrals.manage (referral links, Task 1);
  // bank_names.review (You collect bank-name check, Task 2).
  // giving.route and giving.fees (Giving phase 2 foundation): owner-only.
  // developers.view and developers.manage (public API step 8).
  assert.equal(OPS_PERMISSIONS.length, 37);
  for (const name of ['giving.route', 'giving.fees']) {
    assert.equal(OPS_CATALOGUE[name].sensitive, true, name);
    assert.equal(OPS_CATALOGUE[name].group, 'money', name);
  }
  assert.deepEqual(OPS_CATALOGUE['referrals.view'], {
    description:
      'See referral links, BRMs and their numbers, and the flag queue',
    group: 'people',
    sensitive: false,
  });
  assert.deepEqual(OPS_CATALOGUE['referrals.manage'], {
    description:
      'Make and end BRMs, switch codes off, clear flags, change referral settings; exclude or move a referral with a second person',
    group: 'people',
    sensitive: true,
  });
  assert.ok(SERIOUS_ACTIONS.includes('changelog.publish'));
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['changelog.publish'],
    'changelog.publish',
  );
  assert.equal(
    SERIOUS_ACTION_WORDS['changelog.publish'],
    'Show users a What’s new entry',
  );
});

// Paid Pro (owner, 9 Nov 2026): staff set the Pro price; a change needs a second person.
test('pro.price is sensitive and in money; pro_price.change maps to it', () => {
  assert.equal(OPS_CATALOGUE['pro.price'].sensitive, true);
  assert.equal(OPS_CATALOGUE['pro.price'].group, 'money');
  assert.ok(SERIOUS_ACTIONS.includes('pro_price.change'));
  assert.equal(SERIOUS_ACTION_PERMISSIONS['pro_price.change'], 'pro.price');
  assert.match(SERIOUS_ACTION_WORDS['pro_price.change'], /Pro price/);
});

// Staff announcements (owner-approved, 14 Nov 2026): emailing many people needs a second person.
test('announcements.send is sensitive; announcement.send maps to it', () => {
  assert.equal(OPS_CATALOGUE['announcements.send'].sensitive, true);
  assert.equal(OPS_CATALOGUE['announcements.send'].group, 'content');
  assert.ok(SERIOUS_ACTIONS.includes('announcement.send'));
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['announcement.send'],
    'announcements.send',
  );
  assert.match(SERIOUS_ACTION_WORDS['announcement.send'], /announcement/i);
});

// Fee waivers (spec 2026-11-23 §6): who pays a fee is a money change, with a second person; a
// kind-wide TipMe-pays rule needs its estimated cost confirmed.
test('fee_waiver.set is a serious action on fees.manage, with its confirm error', () => {
  assert.ok(SERIOUS_ACTIONS.includes('fee_waiver.set'));
  assert.equal(SERIOUS_ACTION_PERMISSIONS['fee_waiver.set'], 'fees.manage');
  assert.equal(SERIOUS_ACTION_WORDS['fee_waiver.set'], 'Set who pays a fee');
  assert.equal(OPS_CATALOGUE['fees.manage'].sensitive, true);
  assert.ok(apiErrorCodes.includes('FEE_WAIVER_CONFIRM_REQUIRED'));
});

// Referral links (spec 2026-12-08 §8): excluding a referral and changing its referrer move commission
// numbers, so each needs a second person holding the sensitive referrals.manage.
test('referral.exclude and referral.reassign are serious actions on referrals.manage', () => {
  for (const name of ['referral.exclude', 'referral.reassign']) {
    assert.ok(SERIOUS_ACTIONS.includes(name), name);
    assert.equal(SERIOUS_ACTION_PERMISSIONS[name], 'referrals.manage', name);
  }
  assert.equal(
    SERIOUS_ACTION_WORDS['referral.exclude'],
    'Exclude a referral from the counts',
  );
  assert.equal(
    SERIOUS_ACTION_WORDS['referral.reassign'],
    'Change who a referral is credited to',
  );
  assert.equal(OPS_CATALOGUE['referrals.manage'].sensitive, true);
});

// You collect bank-name check (spec 2026-12-09): approving a bank name that did not match the legal
// name is a money-adjacent decision, so it needs a second person holding the sensitive permission.
test('collect_bank_name.approve is a serious action on bank_names.review', () => {
  assert.ok(SERIOUS_ACTIONS.includes('collect_bank_name.approve'));
  assert.equal(
    SERIOUS_ACTION_PERMISSIONS['collect_bank_name.approve'],
    'bank_names.review',
  );
  assert.ok(SERIOUS_ACTION_WORDS['collect_bank_name.approve'].length > 5);
  assert.deepEqual(OPS_CATALOGUE['bank_names.review'], {
    description:
      'See the bank names that need a staff decision on You collect, and approve or refuse them',
    group: 'money',
    sensitive: true,
  });
});

test('every Giving slice action has words and a permission', () => {
  for (const action of [
    ...GIVING_ROUTE_SERIOUS_ACTIONS,
    ...GIVING_SETTLEMENT_SERIOUS_ACTIONS,
  ]) {
    assert.ok(SERIOUS_ACTION_WORDS[action].length > 0, action);
    assert.ok(OPS_PERMISSIONS.includes(SERIOUS_ACTION_PERMISSIONS[action]));
  }
});

test('the slice homes are wired into the shared lists, and add nothing yet', () => {
  assert.deepEqual(GIVING_NOTIFICATION_KINDS, [
    'giving_verified',
    'giving_more_needed',
    ...GIVING_ROUTE_NOTIFICATION_KINDS,
    ...GIVING_SETTLEMENT_NOTIFICATION_KINDS,
  ]);
  for (const kind of [
    ...GIVING_ROUTE_ISSUE_KINDS,
    ...GIVING_SETTLEMENT_ISSUE_KINDS,
  ])
    assert.ok(ISSUE_KINDS.includes(kind), kind);
  for (const action of [
    ...GIVING_ROUTE_AUDIT_ACTIONS,
    ...GIVING_SETTLEMENT_AUDIT_ACTIONS,
  ])
    assert.ok(GIVING_AUDIT_ACTIONS.includes(action), action);
  // The shared lists start with the base values, in order; slices append after them.
  assert.deepEqual(GIVING_NOTIFICATION_KINDS.slice(0, 2), [
    'giving_verified',
    'giving_more_needed',
  ]);
  assert.deepEqual(
    GIVING_AUDIT_ACTIONS.slice(0, 20),
    BASE_GIVING_AUDIT_ACTIONS,
  );
  const sliceKinds = [
    ...GIVING_ROUTE_ISSUE_KINDS,
    ...GIVING_SETTLEMENT_ISSUE_KINDS,
  ];
  assert.deepEqual(
    ISSUE_KINDS.slice(ISSUE_KINDS.length - sliceKinds.length),
    sliceKinds,
  );
  assert.equal(new Set(ISSUE_KINDS).size, ISSUE_KINDS.length);
});

test('giving.route and giving.fees are held by the owner only', () => {
  for (const name of ['giving.route', 'giving.fees']) {
    assert.ok(OPS_PERMISSIONS.includes(name), name);
    assert.equal(OPS_CATALOGUE[name].sensitive, true, name);
  }
});

test('the Giving fee actions are changed under giving.fees', () => {
  for (const action of ['giving_fees.change', 'giving_fee.set']) {
    assert.ok(GIVING_SETTLEMENT_SERIOUS_ACTIONS.includes(action), action);
    assert.ok(SERIOUS_ACTIONS.includes(action), action);
    assert.equal(SERIOUS_ACTION_PERMISSIONS[action], 'giving.fees', action);
  }
});

test('the Giving limits action is changed under giving.fees', () => {
  const action = 'giving_limits.change';
  assert.ok(GIVING_SETTLEMENT_SERIOUS_ACTIONS.includes(action), action);
  assert.ok(SERIOUS_ACTIONS.includes(action), action);
  assert.equal(SERIOUS_ACTION_PERMISSIONS[action], 'giving.fees', action);
});
