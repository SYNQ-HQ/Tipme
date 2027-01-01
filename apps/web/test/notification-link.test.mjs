import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  COLLECT_BANK_NAME_NOTICES,
  GIVING_COPY,
  GIVING_SETTLEMENT_COPY,
  PAYOUT_BANK_REJECTED_NOTICE,
  REFERRAL_NOTICE_COPY,
  REFERRAL_NOTIFICATION_KINDS,
  WITHDRAW_SPLIT_COPY,
} from '@tipme/contracts/copy';
import { notificationLink } from '../src/lib/notification-link.ts';

// Bank-name check, Task 12 (spec 2026-12-09 BC-9): the bell shows each notice's own title and body
// (written from COLLECT_BANK_NAME_NOTICES when it is stored). The one that asks the person to do
// something, a refused bank, also takes them to where a bank is added.

test('a refused bank leads to Withdraw, the one place a collect recipient adds a bank', () => {
  assert.deepEqual(notificationLink('collect_bank_refused'), {
    href: '/dashboard/withdraw',
    label: 'Add bank account',
  });
  // The notice itself asks for that step.
  assert.match(COLLECT_BANK_NAME_NOTICES.refused.body, /Add an account/);
});

// S4 gap 3 (owner, 18 Dec 2026): a You collect page that has paused tips is asked to add the bank.
test('a paused page’s notice leads to Withdraw, where the bank is added', () => {
  assert.deepEqual(notificationLink('collect_page_paused'), {
    href: '/dashboard/withdraw',
    label: 'Add bank account',
  });
});

// Partner event gaps (spec 2026-12-11): the partner refused the person's payout bank, so they add another.
test('a bank the partner rejected leads to the bank account card in Settings', () => {
  assert.deepEqual(notificationLink('payout_bank_rejected'), {
    href: '/dashboard/settings#get-paid',
    label: 'Add bank account',
  });
  // Withdraw's own link, for a bank to add again, says so (the first add has no "again").
  assert.equal(WITHDRAW_SPLIT_COPY.bankLink, 'Add bank account again');
  assert.deepEqual(PAYOUT_BANK_REJECTED_NOTICE, {
    title: 'Your bank account wasn’t accepted',
    body: 'Our payment partner can’t pay to this account. Please add another.',
  });
  assert.doesNotMatch(
    `${PAYOUT_BANK_REJECTED_NOTICE.title} ${PAYOUT_BANK_REJECTED_NOTICE.body}`,
    /bachs/i,
  );
});

test('a review or an approval asks nothing of the person, so it has no link', () => {
  assert.equal(notificationLink('collect_bank_review'), null);
  assert.equal(notificationLink('collect_bank_approved'), null);
  assert.equal(notificationLink('tip'), null);
});

test('a business invitation still leads to the Work page', () => {
  assert.deepEqual(notificationLink('business_invitation'), {
    href: '/dashboard/work',
    label: 'See the invitation',
  });
});

test('every referral notice leads to Referrals', () => {
  assert.equal(REFERRAL_NOTIFICATION_KINDS.length > 0, true);
  for (const kind of REFERRAL_NOTIFICATION_KINDS)
    assert.deepEqual(notificationLink(kind), {
      href: '/dashboard/referrals',
      label: REFERRAL_NOTICE_COPY.seeReferrals,
    });
});

test('the bell takes its links from notificationLink, not its own kinds', () => {
  const bell = readFileSync(
    new URL(
      '../src/components/dashboard/notification-bell.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(
    bell,
    /notificationLink\(\s*n\.kind,\s*n\.givingOrganisationId,\s*n\.businessId,?\s*\)/,
  );
  assert.doesNotMatch(bell, /n\.kind === 'business_invitation'/);
});

test('a Business Pro notice opens that business’s Plan screen, and nothing without a business', () => {
  for (const kind of [
    'business_pro_ending',
    'business_pro_ended',
    'business_pro_renewal_failed',
  ]) {
    assert.deepEqual(notificationLink(kind, null, 'biz-1'), {
      href: '/dashboard/business?business=biz-1#plan',
      label: 'See the plan',
    });
    assert.equal(notificationLink(kind), null);
  }
});

const ORG = '0b0e6a52-1c2d-4e3f-8a4b-5c6d7e8f9a0b';

test('a verified organisation’s notice opens its Giving tab', () => {
  assert.deepEqual(notificationLink('giving_verified', ORG), {
    href: `/dashboard/giving?org=${ORG}`,
    label: GIVING_COPY.notices.verifiedLink,
  });
});

test('more needed opens the Verification section', () => {
  assert.deepEqual(notificationLink('giving_more_needed', ORG), {
    href: `/dashboard/giving?org=${ORG}#verification`,
    label: GIVING_COPY.notices.moreLink,
  });
});

test('a Giving notice with no organisation has no link', () => {
  assert.equal(notificationLink('giving_verified', null), null);
  assert.equal(notificationLink('giving_more_needed', null), null);
});

// Giving phase 2, slice 2, Task 10: the route notices lead to How gifts reach you.
test('the route notices lead to the route section of their organisation, and to nothing without one', () => {
  for (const kind of [
    'giving_route_switched',
    'giving_direct_account_ready',
    'giving_direct_account_action_needed',
  ]) {
    const link = notificationLink(kind, 'org-1');
    assert.equal(link?.href, '/dashboard/giving?org=org-1#route');
    assert.ok(link?.label);
    assert.equal(notificationLink(kind), null);
  }
});

test('a bank decision opens the bank section of that organisation', () => {
  for (const kind of ['giving_bank_approved', 'giving_bank_refused'])
    assert.deepEqual(notificationLink(kind, ORG), {
      href: `/dashboard/giving?org=${ORG}#bank`,
      label: GIVING_SETTLEMENT_COPY.bankLink,
    });
});

test('a decision on a business’s new name opens that business’s details', () => {
  for (const [kind, label] of [
    ['business_name_approved', 'See your business'],
    ['business_name_refused', 'Try another name'],
  ]) {
    assert.deepEqual(notificationLink(kind, null, 'biz-1'), {
      href: '/dashboard/business?business=biz-1#details',
      label,
    });
    assert.equal(notificationLink(kind, null, null), null);
  }
});

test('a decision on a business’s bank opens that business’s bank account', () => {
  for (const kind of ['business_bank_approved', 'business_bank_refused']) {
    assert.deepEqual(notificationLink(kind, null, 'biz-1'), {
      href: '/dashboard/business?business=biz-1#business-bank',
      label: 'See the bank account',
    });
    assert.equal(notificationLink(kind, null, null), null);
  }
});

test('a bank decision with no organisation has no link', () => {
  assert.equal(notificationLink('giving_bank_approved', null), null);
  assert.equal(notificationLink('giving_bank_refused', null), null);
});

test('a withdrawal outcome opens the settlement page of that organisation', () => {
  for (const kind of ['giving_withdrawal_paid', 'giving_withdrawal_failed'])
    assert.deepEqual(notificationLink(kind, ORG), {
      href: `/dashboard/giving/settlement?org=${ORG}`,
      label: GIVING_SETTLEMENT_COPY.settlementLink,
    });
});

test('a withdrawal outcome with no organisation has no link', () => {
  assert.equal(notificationLink('giving_withdrawal_paid', null), null);
  assert.equal(notificationLink('giving_withdrawal_failed', null), null);
});
