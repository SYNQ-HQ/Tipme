// The poster Settings' decisions (SCREENS.md §8, plan 2026-12-13 dashboard remake): pure, so they
// are unit tested. Relative imports only: node --test reads this file.

/**
 * The seven sections, as today's Settings has them (sections/section.tsx), in its order. Each id is
 * the hash that opens it, so today's links (/dashboard/settings#paid) keep working.
 */
export const POSTER_SETTINGS_SECTIONS = [
  { id: 'page', title: 'My page' },
  { id: 'yours', title: 'Make it yours' },
  { id: 'paid', title: 'Getting paid' },
  { id: 'notifications', title: 'Notifications' },
  { id: 'security', title: 'Sign-in and security' },
  { id: 'plan', title: 'Plan' },
  { id: 'data', title: 'Your data and page' },
] as const;

export type PosterSettingsSection =
  (typeof POSTER_SETTINGS_SECTIONS)[number]['id'];

/** Parts that other pages link to by their own id, and the section that holds each. */
const PART_SECTION: Record<string, PosterSettingsSection> = {
  'page-studio': 'page',
  photo: 'page',
  handle: 'page',
  links: 'page',
  'tip-amounts': 'page',
  cover: 'page',
  thanks: 'yours',
  'already-yours': 'yours',
  payments: 'paid',
  'get-paid': 'paid',
  emails: 'notifications',
  popups: 'notifications',
  contact: 'security',
  recovery: 'security',
  pro: 'plan',
};

/**
 * The section a hash opens: a section's own id, or the section holding a part (#handle is in My
 * page). Anything else opens the first section, as the reference's #/settings does.
 */
export function sectionForHash(hash: string): PosterSettingsSection {
  const id = hash.replace(/^#/, '');
  const own = POSTER_SETTINGS_SECTIONS.find((s) => s.id === id);
  if (own) return own.id;
  return PART_SECTION[id] ?? 'page';
}

/** The balance lines the close-account guard reads (DashboardSummary, decimal minor units). */
export type CloseAccountMoney = {
  availableMinor: string;
  confirmingMinor: string;
  keptMinor: string;
  onItsWayMinor: string;
  refundHeldMinor: string;
};

const ZERO = BigInt(0);

export type CloseAccountHold =
  { kind: 'withdraw'; minor: bigint } | { kind: 'waiting' } | null;

/**
 * Why the account can't be closed yet, in the server's order (refuseWhileMoneyIsTheirs): money in
 * the balance is withdrawn first ("Withdraw ₦X first"); money still confirming, kept, on its way or
 * held for a refund has to settle. A debt doesn't hold it. An unread balance (null) holds nothing:
 * the form shows and the server still refuses with HAS_BALANCE.
 */
export function closeAccountHold(
  money: CloseAccountMoney | null,
): CloseAccountHold {
  if (!money) return null;
  const available = BigInt(money.availableMinor);
  if (available > ZERO) return { kind: 'withdraw', minor: available };
  const held = [
    money.confirmingMinor,
    money.keptMinor,
    money.onItsWayMinor,
    money.refundHeldMinor,
  ].some((minor) => BigInt(minor) > ZERO);
  return held ? { kind: 'waiting' } : null;
}
