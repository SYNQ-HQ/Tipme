/**
 * The welcome's last screen for someone on You collect who has no bank yet (audit #4, owner 17 Dec
 * 2026): the next step says so, and adding the bank account is the main action. Adding goes to
 * Withdraw, the one place to add it. Null for everyone else, so their screen is unchanged.
 */
export function welcomeBankNext(needsBank: boolean) {
  return needsBank
    ? {
        line: 'Next: add your bank account so you can withdraw your tips.',
        action: { label: 'Add bank account', href: '/dashboard/withdraw' },
      }
    : null;
}
