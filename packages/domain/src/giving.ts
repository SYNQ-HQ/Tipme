import { basisPointsOf } from './fees.js';
import { isReservedHandle } from './handles.js';
import {
  businessSlugProblem,
  locationSlugProblem,
  type SlugProblem,
} from './business.js';

/*
 * TipMe Giving's rules (spec 2026-11-23, §3, §6.3, §7; plan 2026-11-26-tipme-giving-phase1). The
 * string tuples below are copies of `@tipme/contracts`' (contracts can't import domain, ruling G-R6);
 * apps/api/test/giving-contract-agree.test.mjs fails if they drift.
 */

export const GIVING_ORG_TYPES = [
  'church',
  'mosque',
  'other_religious',
  'ngo_charity',
  'other',
] as const;
export type GivingOrgType = (typeof GIVING_ORG_TYPES)[number];

export const GIVING_ICONS = [
  'coins',
  'gift',
  'sparkles',
  'building',
  'heart',
  'dots',
  'book',
  'users',
  'home',
  'sun',
  'star',
  'leaf',
] as const;
export type GivingIcon = (typeof GIVING_ICONS)[number];

/** Created with every organisation, in this order (§6.3). */
export const GIVING_DEFAULT_CATEGORIES: readonly {
  slug: string;
  name: string;
  icon: GivingIcon;
}[] = [
  { slug: 'tithe', name: 'Tithe', icon: 'coins' },
  { slug: 'offering', name: 'Offering', icon: 'gift' },
  { slug: 'thanksgiving', name: 'Thanksgiving', icon: 'sparkles' },
  { slug: 'building-project', name: 'Building Project', icon: 'building' },
  { slug: 'welfare', name: 'Welfare', icon: 'heart' },
  { slug: 'other', name: 'Other', icon: 'dots' },
];

export const GIVING_FREE_CATEGORY_LIMIT = 6;
/** Admins besides the owner on Free (G6). */
export const GIVING_FREE_ADMIN_LIMIT = 1;
export const GIVING_PRO_ADMIN_LIMIT = 25;
/** G4: the spec's ₦1,000 is below the ₦2,000 platform minimum, so the defaults start at ₦2,000. */
export const GIVING_DEFAULT_QUICK_PICKS_MINOR = [
  200_000n,
  500_000n,
  1_000_000n,
] as const;
/** How a gift's money reaches the organisation: straight to it, or through TipMe's own account (§5.2). */
export const GIVING_ROUTES = ['direct', 'collect'] as const;
export type GivingRoute = (typeof GIVING_ROUTES)[number];
export const GIVING_DEFAULT_ROUTE: GivingRoute = 'collect';

export type GivingNotTakingReason =
  | 'not_verified'
  | 'collect_off'
  | 'route_unavailable'
  | 'owner_closed'
  | 'account_not_ready';

/** What a copy of the API can do: which routes have a chosen collection, and the collect switch. */
export interface GivingReadiness {
  wired: Readonly<Record<GivingRoute, boolean>>;
  collectOn: boolean;
  /** The provider each route's collection is on (the name an account check looks for). */
  providers: Readonly<Record<GivingRoute, string>>;
}

/**
 * Whether an organisation takes gifts now, and if not, why. The order is the refusal order: an
 * unverified organisation first, then a You collect organisation while `giving_collect` is off, then
 * a route this copy has no collection for, then a route whose partner account (and, for You collect,
 * bank) isn't ready. A copy that can't take the route says so before the organisation's own setup.
 */
export function givingReadiness(
  input: {
    verified: boolean;
    route: GivingRoute;
    accountReady: boolean;
  } & GivingReadiness,
): { takingGifts: boolean; reason: GivingNotTakingReason | null } {
  const reason: GivingNotTakingReason | null = !input.verified
    ? 'not_verified'
    : input.route === 'collect' && !input.collectOn
      ? 'collect_off'
      : !input.wired[input.route]
        ? 'route_unavailable'
        : !input.accountReady
          ? 'account_not_ready'
          : null;
  return { takingGifts: reason === null, reason };
}

/** The error a refused gift answers: not_verified, collect_off, owner_closed and account_not_ready are one; an unchosen route is the other. */
export function givingRefusalCode(
  reason: GivingNotTakingReason | null,
): 'GIVING_NOT_TAKING_GIFTS' | 'GIVING_COLLECTION_NOT_CHOSEN' | null {
  if (reason === null) return null;
  return reason === 'route_unavailable'
    ? 'GIVING_COLLECTION_NOT_CHOSEN'
    : 'GIVING_NOT_TAKING_GIFTS';
}
export const GIVING_DEFAULT_GRACE_DAYS = 14;
/** A receipt email not shared with the organisation is deleted after this many days (§8). */
export const GIVING_RECEIPT_EMAIL_DAYS = 180;
/**
 * Days a failed gift keeps its sealed receipt link (Task 18): long enough for a late bank transfer
 * over a weekend or a bank holiday to still be receipted, then cleared, shared or not.
 */
export const GIVING_RECEIPT_LINK_DAYS = 7;
/**
 * Days a gift's provider event keeps its payload as it came (final review A, M6). A real partner's
 * usually names the payer in plain text, so it goes long before an unshared receipt email (180):
 * past the late-payment window (7) with room for staff to look into a money issue, then the payload
 * is emptied and the row (type, time, gift, event id for dedupe) stays. Provisional until D-07.
 */
export const GIVING_GIFT_EVENT_PAYLOAD_DAYS = 30;
/** Longest analytics period: Free 92 days, Pro 3 years (G7). */
export const GIVING_FREE_RANGE_DAYS = 92;
export const GIVING_PRO_RANGE_DAYS = 1096;

/** An organisation's address part: Business's charset, 3 to 40 long, never a reserved word (G2). */
export function organisationSlugProblem(
  raw: string,
): SlugProblem | 'too_short' | 'reserved' | null {
  const problem = businessSlugProblem(raw);
  if (problem) return problem;
  if (raw.length < 3) return 'too_short';
  // An active staff reservation is checked where the database is available.
  return isReservedHandle(raw) ? 'reserved' : null;
}

/** A branch's or category's address part: 1 to 30 long, one namespace per organisation (G2). */
export const givingPathSlugProblem = (raw: string): SlugProblem | null =>
  locationSlugProblem(raw);

export const GIVING_ROLES = [
  'owner',
  'hq_admin',
  'branch_admin',
  'finance',
  'viewer',
] as const;
export type GivingRole = (typeof GIVING_ROLES)[number];
/** Roles only a Pro organisation can hand out (G6). */
export const GIVING_PRO_ROLES: readonly GivingRole[] = [
  'branch_admin',
  'finance',
  'viewer',
];

export const GIVING_ACTIONS = [
  'view_all',
  'view_branch',
  'manage_org_categories',
  'manage_branch_categories',
  'manage_branches_admins',
  'export',
  'reports',
  'edit_profile',
  'manage_verification_plan',
] as const;
export type GivingAction = (typeof GIVING_ACTIONS)[number];

/** Actions a branch admin may take, but only on their own branch. */
const BRANCH_ADMIN_OWN: ReadonlySet<GivingAction> = new Set([
  'view_branch',
  'manage_branch_categories',
  'export',
  'reports',
]);

const HQ_ADMIN_NOT: ReadonlySet<GivingAction> = new Set([
  'manage_verification_plan',
]);
const FINANCE: ReadonlySet<GivingAction> = new Set([
  'view_all',
  'view_branch',
  'export',
  'reports',
]);
const VIEWER: ReadonlySet<GivingAction> = new Set([
  'view_all',
  'view_branch',
  'reports',
]);

/**
 * Spec §3's permission table. The owner may do everything; an HQ admin everything but verification
 * and plan; a branch admin only the own-branch actions, and only when `where.ownBranch` is true (a
 * missing answer is no); Finance reads, exports and sees reports; a Viewer reads and sees reports.
 */
export function givingMay(
  role: GivingRole,
  action: GivingAction,
  where?: { ownBranch: boolean },
): boolean {
  switch (role) {
    case 'owner':
      return true;
    case 'hq_admin':
      return !HQ_ADMIN_NOT.has(action);
    case 'branch_admin':
      return BRANCH_ADMIN_OWN.has(action) && where?.ownBranch === true;
    case 'finance':
      return FINANCE.has(action);
    case 'viewer':
      return VIEWER.has(action);
  }
}

/**
 * Branches count only while the organisation is on Pro and has them on (§6.4, §7.1; ruling G-R8).
 * Turning them off, or a lapse, keeps every branch row; nothing reads them while this is false.
 */
export function branchesInForce(org: {
  plan: 'free' | 'pro';
  branchesOn: boolean;
}): boolean {
  return org.plan === 'pro' && org.branchesOn;
}

/**
 * What a lapse keeps by default when the owner chose nothing (spec §7.1, §10): the `limit` (Free's
 * 6) organisation categories with the most gifts in the last 90 days, ties to the lower position.
 * The caller passes active organisation-level categories only.
 */
export function defaultKeptCategories(
  rows: readonly { id: string; giftsLast90Days: number; position: number }[],
  limit: number = GIVING_FREE_CATEGORY_LIMIT,
): string[] {
  return [...rows]
    .sort(
      (a, b) =>
        b.giftsLast90Days - a.giftsLast90Days ||
        a.position - b.position ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, Math.max(0, limit))
    .map((row) => row.id);
}

/**
 * The admin a lapse keeps by default (spec §7.1, §10): the longest-serving, the smaller id on a
 * tie; null with none. The caller passes open HQ admins only (ruling G-R13).
 */
export function defaultKeptAdmin(
  rows: readonly { id: string; createdAt: Date }[],
): string | null {
  let best: { id: string; createdAt: Date } | null = null;
  for (const row of rows) {
    if (
      best === null ||
      row.createdAt.getTime() < best.createdAt.getTime() ||
      (row.createdAt.getTime() === best.createdAt.getTime() && row.id < best.id)
    )
      best = row;
  }
  return best?.id ?? null;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A gift's reference for receipts and support: `TMG-XXXX-XXXX`, Crockford base32 (no I, L, O, U).
 * Eight random bytes, each kept to its low five bits, so every character is equally likely.
 */
export function newGiftReference(random?: Uint8Array): string {
  const bytes = random ?? globalThis.crypto.getRandomValues(new Uint8Array(8));
  if (bytes.length < 8)
    throw new Error('a gift reference needs 8 random bytes');
  let chars = '';
  for (let i = 0; i < 8; i += 1) chars += CROCKFORD[(bytes[i] as number) & 31];
  return `TMG-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/**
 * The organisation's all-in fee on a gift, by plan (P2-6): Free 3%, Pro 2.5%, in basis points. The
 * fee covers everything, card cost included; the giver pays exactly the amount they chose (P2-5).
 */
export const GIVING_FEE_DEFAULTS: { freeBps: bigint; proBps: bigint } = {
  freeBps: 300n,
  proBps: 250n,
};

/**
 * What a gift costs and who gets what (P2-5): the giver pays the amount, the organisation pays the
 * fee out of it, so `feeMinor + organisationMinor` is the amount. `feeMinor` is also TipMe's share,
 * which the checkout methods read (card only where it covers the card cost).
 *
 * Under a Giving fee waiver (Task 19, fee waivers W1) TipMe pays the fee: it is `0n` at `0n` bps (so
 * bank transfer only, profit guards 27 Nov 2026), and `feeWaiverId` names the rule, which the gift
 * records.
 */
export interface GiftPrice {
  giverTotalMinor: bigint;
  feeBps: bigint;
  feeMinor: bigint;
  organisationMinor: bigint;
  /** The fee waiver rule TipMe pays the fee under, or null. */
  feeWaiverId: string | null;
}

/**
 * The rates a gift is priced with: the plan rates, and the organisation's own fee when it has one
 * (P2-7), which overrides the plan rate on Free and Pro alike.
 */
export interface GiftFeeRates {
  freeBps: bigint;
  proBps: bigint;
  customBps: bigint | null;
}

export function priceGift(input: {
  amountMinor: bigint;
  plan: 'free' | 'pro';
  /** Who pays the gift fee now (`givingFeeWaiver`): `tipme` under a rule, else `default`. */
  waiver: { payer: 'tipme' | 'default'; ruleId: string | null };
  /** The rates in force; the defaults when absent. */
  rates?: { freeBps: bigint; proBps: bigint };
  /** The organisation's own fee (P2-7): overrides the plan rate on any plan; a waiver still wins. */
  customBps?: bigint | null;
}): GiftPrice {
  const { waiver, amountMinor } = input;
  if (waiver.payer === 'tipme') {
    if (waiver.ruleId === null)
      throw new RangeError('a TipMe-pays waiver names its rule');
    return {
      giverTotalMinor: amountMinor,
      feeBps: 0n,
      feeMinor: 0n,
      organisationMinor: amountMinor,
      feeWaiverId: waiver.ruleId,
    };
  }
  const rates = input.rates ?? GIVING_FEE_DEFAULTS;
  const feeBps =
    input.customBps ?? (input.plan === 'pro' ? rates.proBps : rates.freeBps);
  const feeMinor = basisPointsOf(amountMinor, feeBps);
  return {
    giverTotalMinor: amountMinor,
    feeBps,
    feeMinor,
    organisationMinor: amountMinor - feeMinor,
    feeWaiverId: null,
  };
}
