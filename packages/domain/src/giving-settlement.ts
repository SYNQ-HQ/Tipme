import { nameWords, type BankNameMatch } from './bank-name-match.js';
import { withdrawalMinimumMinor } from './fees.js';

/*
 * Slice 3's pure rules for Giving settlement (gift fee rates, limits, withdrawals). Slice 3 adds its
 * domain code here and nowhere else.
 */

/** The bounds a Giving gift fee may be set to, in basis points: 1.5% to 10% (the table holds the same). */
export const GIVING_FEE_BPS_MIN = 150n;
export const GIVING_FEE_BPS_MAX = 1000n;

/** null when `bps` is a Giving gift fee that may be set (150 to 1000); else the reason, in staff words. */
export function givingFeeBpsProblem(bps: bigint): string | null {
  if (bps < GIVING_FEE_BPS_MIN || bps > GIVING_FEE_BPS_MAX)
    return 'A Giving fee must be between 1.5% and 10%';
  return null;
}

/**
 * The limits that govern an organisation's gifts before they reach its bank (spec call S13), all
 * staff settings: the most it can withdraw in a Lagos day, the most in its first withdrawal, the
 * first gifts that arrive with no wait, and the wait for the rest (halved per clean day).
 */
export interface GivingLimits {
  /** The most an organisation can withdraw in a Lagos day (kobo). */
  dailyLimitMinor: bigint;
  /** The most it can withdraw the first time (kobo). */
  firstWithdrawalCapMinor: bigint;
  /** The first gifts it receives that arrive with no wait (kobo; 0 turns it off). */
  allowanceMinor: bigint;
  /** A new gift's share is sent this many hours after the gift settles, before any halving. */
  delayHours: number;
}

/** ₦2,000,000 a day, ₦500,000 the first time, ₦200,000 with no wait, a 24 hour wait (spec §7). */
export const GIVING_LIMIT_DEFAULTS: Readonly<GivingLimits> = Object.freeze({
  dailyLimitMinor: 200_000_000n,
  firstWithdrawalCapMinor: 50_000_000n,
  allowanceMinor: 20_000_000n,
  delayHours: 24,
});

const DAILY_LIMIT_MIN_MINOR = 1_000_000n; // ₦10,000
const LIMIT_MAX_MINOR = 5_000_000_000n; // ₦50,000,000
const DELAY_HOURS_MAX = 168;

/** null when `l` is a set of Giving limits that may be stored (the table's checks agree); else the reason, in staff words. */
export function givingLimitsProblem(l: GivingLimits): string | null {
  if (
    l.dailyLimitMinor < DAILY_LIMIT_MIN_MINOR ||
    l.dailyLimitMinor > LIMIT_MAX_MINOR
  )
    return 'The daily limit must be between ₦10,000 and ₦50,000,000';
  if (
    l.firstWithdrawalCapMinor < withdrawalMinimumMinor() ||
    l.firstWithdrawalCapMinor > l.dailyLimitMinor
  )
    return 'The first withdrawal limit must be at least the smallest withdrawal and no more than the daily limit';
  if (l.allowanceMinor < 0n || l.allowanceMinor > LIMIT_MAX_MINOR)
    return 'The no-wait allowance must be between ₦0 and ₦50,000,000';
  if (
    !Number.isInteger(l.delayHours) ||
    l.delayHours < 0 ||
    l.delayHours > DELAY_HOURS_MAX
  )
    return 'The wait must be a whole number of hours from 0 to 168';
  return null;
}

/** Filler words dropped from both names before comparing (call S5). */
export const ORGANISATION_NAME_FILLER: readonly string[] = [
  'the',
  'of',
  'and',
  'ltd',
  'limited',
  'plc',
  'inc',
  'incorporated',
  'trustees',
  'registered',
  'rc',
  'gte',
  'llc',
  'co',
  'company',
  'nig',
  'nigeria',
];

const FILLER_SET: ReadonlySet<string> = new Set(ORGANISATION_NAME_FILLER);
const withoutFiller = (words: string[]) =>
  words.filter((word) => !FILLER_SET.has(word));
const initialsOf = (words: string[]) =>
  words.map((word) => word.charAt(0)).join('');

/**
 * Compares an organisation's registered name with the account name its bank returns (spec §8, call
 * S5), after dropping filler words from both. `match` when the words left are the same set;
 * `partial` when they share a word of three letters or more, or one side is a single word that is
 * the initials of the other side's words (RCCG for Redeemed Christian Church of God), counted with
 * or without the filler; `none` otherwise, or when either side has nothing left. Only a match
 * passes on its own: a partial goes to staff.
 */
export function compareOrganisationBankName(
  registeredName: string,
  bankName: string,
): BankNameMatch {
  const allA = nameWords(registeredName);
  const allB = nameWords(bankName);
  const a = withoutFiller(allA);
  const b = withoutFiller(allB);
  if (a.length === 0 || b.length === 0) return 'none';
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === setB.size && [...setA].every((word) => setB.has(word)))
    return 'match';
  if ([...setA].some((word) => word.length >= 3 && setB.has(word)))
    return 'partial';
  const initialsOfOther = (single: string[], other: string[][]) =>
    single.length === 1 &&
    other.some((words) => single[0] === initialsOf(words));
  if (initialsOfOther(a, [b, allB]) || initialsOfOther(b, [a, allA]))
    return 'partial';
  return 'none';
}

/**
 * The order an organisation's accounts are drained in by a withdrawal (slice 3b): the receive-only
 * account first, then the merchant one.
 */
export const GIVING_WITHDRAWAL_ORDER = ['receive_only', 'merchant'] as const;
export type GivingWithdrawalAccountKind =
  (typeof GIVING_WITHDRAWAL_ORDER)[number];
