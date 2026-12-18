import type { AttentionItem } from './owner-attention';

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

/**
 * The welcome's last screen for a page that will be paid directly and has no payment account yet
 * (S4, owner 18 Dec 2026): while You collect sign-ups are paused a new page is direct, so the next
 * step is the direct setup, in the dashboard to-do's own words and link. Null for everyone else.
 */
export function welcomeSetupNext(attention: AttentionItem[] | null) {
  const setup = attention?.find((item) => item.id === 'set_up_payments');
  return setup?.action
    ? {
        line: 'Next: set up payments to start receiving tips.',
        action: setup.action,
      }
    : null;
}
