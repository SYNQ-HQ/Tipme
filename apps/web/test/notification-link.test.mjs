import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  COLLECT_BANK_NAME_NOTICES,
  REFERRAL_NOTICE_COPY,
  REFERRAL_NOTIFICATION_KINDS,
  WITHDRAW_SPLIT_COPY,
} from '@tipme/contracts/copy';
import { notificationLink } from '../src/lib/notification-link.ts';

// Bank-name check, Task 12 (spec 2026-12-09 BC-9): the bell shows each notice's own title and body
// (written from COLLECT_BANK_NAME_NOTICES when it is stored). The one that asks the person to do
// something, a refused bank, also takes them to where a bank is added.

test('a refused bank leads to Get paid, in the words Withdraw already uses', () => {
  assert.deepEqual(notificationLink('collect_bank_refused'), {
    href: '/dashboard/settings#get-paid',
    label: WITHDRAW_SPLIT_COPY.bankLink,
  });
  // The notice itself asks for that step.
  assert.match(COLLECT_BANK_NAME_NOTICES.refused.body, /Add an account/);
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
  assert.match(bell, /notificationLink\(n\.kind\)/);
  assert.doesNotMatch(bell, /n\.kind === 'business_invitation'/);
});
