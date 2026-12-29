// The poster Settings' decisions (SCREENS.md §8, plan 2026-12-13 dashboard remake): pure, so they
// are unit tested. Relative imports only: node --test reads this file.

import {
  MONEY_MOVING_REFUSALS,
  type AccountEndWords,
} from './account-end-words.ts';
import { proFeatureGroups } from './pro-features.ts';

/**
 * The seven sections, as today's Settings has them (sections/section.tsx), in its order. Each id is
 * the hash that opens it, so today's links (/dashboard/settings#paid) keep working.
 */
export const POSTER_SETTINGS_SECTIONS = [
  { id: 'page', title: 'My page' },
  { id: 'yours', title: 'Make it yours' },
  { id: 'paid', title: 'Bank account' },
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
  'this-device': 'notifications',
  contact: 'security',
  recovery: 'security',
  'connected-apps': 'security',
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

/**
 * The close-account form's words in the poster Settings: "close" throughout, never "delete" (owner,
 * 13 Dec 2026). Closing keeps money and tip records (they name ids only, as the law requires) and
 * erases the person's details and page (packages/database deleteAccount), so the account is closed,
 * not erased. The person types CLOSE; the request still sends the API's own `DELETE`.
 */
export const CLOSE_ACCOUNT_WORDS: AccountEndWords = {
  heading: 'Close your account',
  body: 'This removes your page and your details. Records of past tips are kept, as the law requires, without your details. Your username is held for 90 days.',
  word: 'CLOSE',
  label: 'Type CLOSE to confirm',
  mismatch: 'Type CLOSE to confirm.',
  submit: 'Close my account',
  codeNote: 'We’ve sent a code to your email. Enter it to close your account.',
  refusals: {
    HAS_BALANCE:
      'You can’t close your account while money is still confirming or in your balance.',
    STAFF_CANNOT_DELETE:
      'Staff accounts can’t be closed. Ask an owner to remove your staff access first.',
    BUSINESS_LAST_OWNER:
      'You’re the only owner of a business on TipMe. Make someone else an owner of it first.',
    ...MONEY_MOVING_REFUSALS,
    other: 'We couldn’t close your account. Please try again.',
  },
};

/**
 * The sections kept mounted after a visit, so unsaved edits survive a section switch until the
 * person leaves Settings (owner, 13 Dec 2026): held in the page's own state, never stored. In the
 * nav's order; the same list back when the section is already kept, so nothing remounts.
 */
export function keepSection(
  kept: readonly PosterSettingsSection[],
  next: PosterSettingsSection,
): readonly PosterSettingsSection[] {
  if (kept.includes(next)) return kept;
  return POSTER_SETTINGS_SECTIONS.map((s) => s.id).filter(
    (id) => id === next || kept.includes(id),
  );
}

/** A section's title, as the nav shows it: what the section swap announces politely. */
export function sectionTitle(id: PosterSettingsSection): string {
  return POSTER_SETTINGS_SECTIONS.find((s) => s.id === id)?.title ?? '';
}

export type CloseAccountStage =
  | { kind: 'reading' }
  | { kind: 'failed' }
  | { kind: 'withdraw'; minor: bigint }
  | { kind: 'waiting' }
  | { kind: 'form' };

/**
 * What the close-account sheet shows. It fails closed: while the balance is being read, or when it
 * couldn't be read, there is no delete form (the server would still refuse, but the sheet never
 * offers what it can't check). A read balance decides as closeAccountHold does.
 */
export function closeAccountStage(
  read: 'reading' | 'failed' | CloseAccountMoney,
): CloseAccountStage {
  if (read === 'reading') return { kind: 'reading' };
  if (read === 'failed') return { kind: 'failed' };
  return closeAccountHold(read) ?? { kind: 'form' };
}

/** The live fee read (lib/plan-fee-line.ts PlanFeeRead), as far as the tiles need it. */
type FeeRead =
  | { state: 'reading' }
  | { state: 'failed' }
  | { state: 'read'; fees: { freePercent: number; proPercent: number } };

export type PlanTile = {
  id: 'free' | 'pro';
  current: boolean;
  /** Decimal minor units: Free is 0; Pro is the server's price, or null when none was sent. */
  priceMinor: string | null;
  /**
   * The old price staff stored, struck through next to the price (owner, 13 Dec 2026); null unless
   * it is a number above the live price. Pro only.
   */
  oldPriceMinor: string | null;
  /** The reference's "Price drop" tag: shown exactly when the old price is. */
  priceDrop: boolean;
  /** TipMe's share of each tip as staff set it; null until read (never a guess). */
  feePercent: number | null;
  /** On Pro: the ISO date the paid month runs to, when there is one. */
  until: string | null;
  /**
   * On Pro with a paid-until date and auto-renew not on: the date the page moves to Free ("You'll
   * move to Free on 12 Jan", owner 13 Dec). Null otherwise; there is no "Switch to Free".
   */
  movesToFree: string | null;
  /**
   * Today's real actions only (the old Pro card's): buy a first month, pay for the next one after
   * a paid month, or ask for Pro while buying is closed.
   */
  action: 'buy' | 'next' | 'ask' | null;
};

/** The old price to strike: a whole number of minor units strictly above a read live price, else null. */
export function struckOldPrice(
  priceMinor: string | null,
  oldMinor: string | null | undefined,
): string | null {
  if (priceMinor === null || oldMinor == null) return null;
  if (!/^[0-9]{1,15}$/.test(priceMinor) || !/^[0-9]{1,15}$/.test(oldMinor))
    return null;
  return BigInt(oldMinor) > BigInt(priceMinor) ? oldMinor : null;
}

/**
 * The reference's Free and Pro tiles from today's reads (/v1/me/pro, /v1/plan-fees). The Pro tile
 * strikes the stored old price (and carries "Price drop") only while it is above the live price;
 * otherwise nothing is struck through. Free has no action (the product
 * has no switch to Free). Pro offers today's purchase when it is for sale and no payment is being
 * confirmed or already started ("Pay for next month" after a paid month, as the old Pro card
 * did), asking for Pro while buying is closed, and nothing while the plan is still being read.
 */
export function planTiles(input: {
  onPro: boolean;
  priceMinor: string | null;
  /** The stored old price from the same read; absent when staff set none. */
  oldPriceMinor?: string | null;
  paidUntil: string | null;
  canBuy: boolean;
  billingOn: boolean | null;
  /** A paid month ran (or runs) on this page: the button pays for the next one. */
  paidMonth: boolean;
  /** A payment back from the checkout is still being confirmed. */
  following: boolean;
  /** A payment was started and not finished: the notice offers to continue it instead. */
  openPending: boolean;
  /** Auto-renew is on for the paid month (the server's read). */
  renewOn: boolean;
  /** Next month is already paid: its own line gives the date, so the tile doesn't repeat it. */
  nextPaid: boolean;
  fees: FeeRead;
}): [PlanTile, PlanTile] {
  const fees = input.fees.state === 'read' ? input.fees.fees : null;
  const old = struckOldPrice(input.priceMinor, input.oldPriceMinor);
  const buying = input.canBuy && !input.following && !input.openPending;
  return [
    {
      id: 'free',
      current: !input.onPro,
      priceMinor: '0',
      oldPriceMinor: null,
      priceDrop: false,
      feePercent: fees?.freePercent ?? null,
      until: null,
      movesToFree: null,
      action: null,
    },
    {
      id: 'pro',
      current: input.onPro,
      priceMinor: input.priceMinor,
      oldPriceMinor: old,
      priceDrop: old !== null,
      feePercent: fees?.proPercent ?? null,
      until: input.onPro ? input.paidUntil : null,
      movesToFree:
        input.onPro && !input.renewOn && !input.nextPaid
          ? input.paidUntil
          : null,
      action: buying
        ? input.paidMonth
          ? 'next'
          : 'buy'
        : !input.onPro && !input.canBuy && input.billingOn === false
          ? 'ask'
          : null,
    },
  ];
}

/**
 * What each plan includes, as the reference's bullets (#/settings/plan .planx ul). Free's lines are
 * true on both routes ("Tips reach your bank": a direct page's tips go straight to the bank, You
 * collect's are paid to it). Pro's are /pro's own feature names, the ones marked for the tile, in
 * /pro's order (owner, 13 Dec 2026). The minimum tip is the caller's read (CURRENT_FEE_POLICY),
 * never written here. The full list stays at "More about Pro".
 */
export function planIncludes(minTip: string): {
  free: readonly string[];
  pro: readonly string[];
} {
  return {
    free: [
      'Your own username, link and QR code',
      `Tips from ${minTip}`,
      'Tips reach your bank',
    ],
    pro: proFeatureGroups(minTip)
      .flatMap((group) => group.items)
      .filter((item) => item.onPlanTile)
      .map((item) => item.name),
  };
}

/** A payment back from the checkout, as today's Pro card follows it (sections/plan.tsx). */
type FollowedRead = {
  kind: 'confirming' | 'paid' | 'failed' | 'expired' | 'review' | 'gave-up';
  balance?: boolean;
};

export type PlanNotice =
  | 'renew-off'
  | 'renew-still-on'
  | 'grace'
  | 'confirming'
  | 'confirming-balance'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'review'
  | 'gave-up'
  | 'load-failed'
  | 'open';

/**
 * The notices above the tiles: every slip today's Pro card shows, in its order, now as poster
 * banners. A failed re-read keeps the plan already on screen (no error), and a started payment is
 * offered only once the plan is read.
 */
export function planNotices(input: {
  hasPlan: boolean;
  loadFailed: boolean;
  followed: FollowedRead | null;
  /** Set only while the paid month has ended and its grace days run. */
  graceEndsAt: string | null;
  openPending: boolean;
  renewOff: 'done' | 'failed' | null;
  renewOn: boolean;
}): PlanNotice[] {
  const out: PlanNotice[] = [];
  if (input.renewOff === 'done' && !input.renewOn) out.push('renew-off');
  if (input.renewOff === 'failed') out.push('renew-still-on');
  if (input.graceEndsAt) out.push('grace');
  if (input.followed)
    out.push(
      input.followed.kind === 'confirming' && input.followed.balance
        ? 'confirming-balance'
        : input.followed.kind,
    );
  if (input.loadFailed && !input.hasPlan) out.push('load-failed');
  if (input.hasPlan && input.openPending) out.push('open');
  return out;
}

/**
 * The Business card's action: none while TipMe for businesses is off (the roles read is null),
 * adding a business for someone who manages none, opening it for someone who does.
 */
export function businessCardAction(
  roles: { manages: readonly unknown[] } | null,
): 'apply' | 'open' | null {
  if (!roles) return null;
  return roles.manages.length > 0 ? 'open' : 'apply';
}
