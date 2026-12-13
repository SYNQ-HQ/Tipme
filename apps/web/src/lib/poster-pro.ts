import type { MyPro, PublicProPrice } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';

// The poster Pro's decisions as pure functions (dashboard poster remake, SCREENS §14). Relative
// imports only: node --test reads this file. No price and no fee is written here: the price is the
// one /pro reads, the rates are the live plan fees, and a number that is not read is not shown.

/** What the price read says, as /pro's ProOffer reads it (lib/pro-buy.ts PriceState). */
export type PriceRead =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'error' }
  | { kind: 'price'; price: PublicProPrice };

export type PriceView =
  | { kind: 'loading' }
  /** No price is set (`none`), or it could not be read (`error`): never a made-up number. */
  | { kind: 'unconfirmed'; why: 'none' | 'error' }
  | {
      kind: 'price';
      amountMinor: string;
      /** The old price staff set, shown struck through ("was ₦5,000"); null when none. */
      oldAmountMinor: string | null;
      canBuy: boolean;
    };

const DIGITS = /^[0-9]{1,15}$/;

/** The old price only while it is a number above the price: never a struck price that isn't. */
function oldPriceOf(price: PublicProPrice): string | null {
  const old = price.oldAmountMinor;
  if (old === undefined || !DIGITS.test(old) || !DIGITS.test(price.amountMinor))
    return null;
  return BigInt(old) > BigInt(price.amountMinor) ? old : null;
}

/**
 * What the screen shows for the price. Buying is offered only when buying is switched on for
 * everyone and, once this page's own plan is read, for this page too (ProOffer, UI-13).
 */
export function priceView(
  read: PriceRead,
  mineBillingOn: boolean | null,
): PriceView {
  if (read.kind === 'loading') return { kind: 'loading' };
  if (read.kind === 'none') return { kind: 'unconfirmed', why: 'none' };
  if (read.kind === 'error') return { kind: 'unconfirmed', why: 'error' };
  return {
    kind: 'price',
    amountMinor: read.price.amountMinor,
    oldAmountMinor: oldPriceOf(read.price),
    canBuy: read.price.billingOn && mineBillingOn !== false,
  };
}

/** The savings sentence in three parts, so the amount can be set in bold (the reference's em). */
export interface SavingsLine {
  before: string;
  amount: string;
  after: string;
}

/**
 * What Pro kept, or would have kept, in the last 12 weeks (owner, 13 Dec 2026): the server's number
 * only (`GET /v1/me/pro` savings), worded by the plan. Null, and nothing shown, while it is missing,
 * zero or not a number.
 */
export function savingsLine(
  pro: { plan: MyPro['plan']; savings?: MyPro['savings'] } | null,
): SavingsLine | null {
  const amountMinor = pro?.savings?.amountMinor;
  if (!pro || amountMinor === undefined || !DIGITS.test(amountMinor))
    return null;
  if (BigInt(amountMinor) <= BigInt(0)) return null;
  const amount = `${formatNaira(amountMinor)} more`;
  return pro.plan === 'pro'
    ? {
        before: 'Pro has kept ',
        amount,
        after: ' for you in the last 12 weeks.',
      }
    : {
        before: 'On Pro you’d have kept ',
        amount,
        after: ' in the last 12 weeks.',
      };
}

/** What a person keeps of each tip at a rate: 100 minus it, to two places (97.5, not 97.50000001). */
export const keepPercent = (ratePercent: number): number =>
  Math.round((100 - ratePercent) * 100) / 100;

export interface Unlock {
  title: string;
  line: string;
}

/**
 * The stamps: only what the /pro page lists as on Pro today (its GROUPS). The first reads the live
 * plan fees; while they are unread or failed it is left out, never the coded default.
 */
export function proUnlocks(
  fees: { freePercent: number; proPercent: number } | null,
): Unlock[] {
  return [
    ...(fees
      ? [
          {
            title: `Keep ${keepPercent(fees.proPercent)}%`,
            line: `of every tip, not ${keepPercent(fees.freePercent)}%`,
          },
        ]
      : []),
    { title: 'Your own minimum', line: 'and up to four amounts' },
    { title: 'Animated covers', line: 'in any colour' },
    { title: 'Every QR style', line: 'and print formats' },
    { title: 'Earnings analytics', line: 'week, month and year' },
    { title: 'Answered first', line: 'when you need help' },
  ];
}

export interface ProStatus {
  onPro: boolean;
  /** "Paid until 30 December 2026.", "Turned on by the TipMe team.", or empty. */
  line: string;
  /** The month after, when it is already paid. */
  next: string | null;
  /** The paid month has ended and the days to pay have not. */
  grace: string | null;
}

/**
 * The plan in words, from `GET /v1/me/pro` and Settings' own lines (plan.tsx). `inGrace` is
 * lib/pro-buy.ts's rule, passed in so this file stays free of the browser's modules.
 */
export function proStatus(
  pro: Pick<MyPro, 'plan' | 'source' | 'current' | 'next'>,
  inGrace: boolean,
  dateOf: (iso: string) => string,
): ProStatus {
  if (pro.plan !== 'pro')
    return { onPro: false, line: '', next: null, grace: null };
  const grace =
    inGrace && pro.current
      ? `Pay by ${dateOf(pro.current.graceEndsAt)} to keep Pro. After that your page goes back to Free; nothing is deleted.`
      : null;
  const line =
    pro.current && !inGrace
      ? `Paid until ${dateOf(pro.current.endsAt)}.`
      : pro.source === 'staff'
        ? 'Turned on by the TipMe team.'
        : '';
  return {
    onPro: true,
    line,
    next: pro.next
      ? `Next month is paid: Pro until ${dateOf(pro.next.endsAt)}.`
      : null,
    grace,
  };
}

/** "You're Pro." plays its moment only when the API's plan moves from not Pro to Pro. */
export const turnedPro = (
  before: MyPro['plan'] | null,
  now: MyPro['plan'],
): boolean => before === 'free' && now === 'pro';

/** An in-flight guard that does not wait for a render: a second `enter()` before `leave()` is refused. */
export function createOnce(): { enter: () => boolean; leave: () => void } {
  let inFlight = false;
  return {
    enter: () => {
      if (inFlight) return false;
      inFlight = true;
      return true;
    },
    leave: () => {
      inFlight = false;
    },
  };
}

/** A page shown again from the back/forward cache (Back from the hosted checkout) frees the key. */
export const resetsBusyOnPageshow = (e: { persisted: boolean }): boolean =>
  e.persisted;

/** The heading: neutral until the plan is known, so a failed read never claims Free to a Pro person. */
export function heading(s: { planKnown: boolean; onPro: boolean }): string {
  if (!s.planKnown) return 'TipMe Pro';
  return s.onPro ? 'You’re Pro.' : 'Keep more of every tip.';
}

/** The words for the one purchase: the overdue month is paid to keep Pro, not as "next month". */
export function payLabel(s: { onPro: boolean; grace: boolean }): string {
  if (!s.onPro) return 'Get Pro';
  return s.grace ? 'Pay to keep Pro' : 'Pay for next month';
}
