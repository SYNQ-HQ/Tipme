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
 * The done screen's line for a live page (owner, 18 Dec 2026): during the You collect sign-ups pause
 * an undecided page can't take tips yet, so it says plainly that tips start soon. Null (the payment
 * status not read yet): nothing, so "can tip you now" never paints first (fix round 2, m3).
 */
export function welcomeLiveLede(tipsStartSoon: boolean | null) {
  if (tipsStartSoon === null) return '';
  return tipsStartSoon
    ? 'Your page is live. Tips start soon. Anyone with your link or QR code will be able to tip you then.'
    : 'Your page is live. Anyone with your link or QR code can tip you now.';
}
