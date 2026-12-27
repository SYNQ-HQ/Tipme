import type {
  GiftReceipt,
  PublicGivingCategory,
  PublicGivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { formatNaira } from '../demo-amount.ts';
import { amountOptions } from '../tip-amounts.ts';
import { giveRefusal } from './give-api.ts';
import { amountProblem } from './give-flow.ts';

// The redesigned giving page (approved on the review board, 27 Dec 2026): one form in place of the
// steps. Pure, so it is tested in Node (test/give-one.test.mjs). The rules are the steps' own; the
// server checks every amount and field again when the gift starts (give-api.ts).

const COPY = GIVING_COPY.page;
const RECEIPT = GIVING_COPY.receipt;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What was typed, as the form holds it. */
export interface GiveTyped {
  categorySlug: string | null;
  /** A quick amount's kobo, 'other' for the typed one, '' for none yet. */
  selection: string;
  custom: string;
  email: string;
  shareContact: boolean;
}

export interface GiveProblems {
  purpose?: string;
  amount?: string;
  email?: string;
}

/** The amount as chosen or typed, or why it can't be given. */
function amountOf(
  { selection, custom }: Pick<GiveTyped, 'selection' | 'custom'>,
  page: PublicGivingPage,
): { minor: bigint } | { problem: string } {
  const min = formatNaira(page.minMinor);
  let minor: bigint | null = null;
  if (selection === 'other') {
    const typed = custom.trim();
    const options = amountOptions({
      presetsMinor: page.quickPicksMinor,
      minMinor: page.minMinor,
    });
    const parsed = options.parse(typed);
    if (parsed === null)
      return {
        problem: options.belowMinimum(typed)
          ? COPY.belowMinimum(min)
          : typed
            ? COPY.amountUnreadable
            : COPY.amountMissing,
      };
    minor = BigInt(parsed);
  } else if (selection) minor = BigInt(selection);
  if (minor === null) return { problem: COPY.amountMissing };
  const wrong = amountProblem(minor, page);
  if (wrong === 'below_min') return { problem: COPY.belowMinimum(min) };
  if (wrong === 'above_max' && page.maxMinor !== null)
    return { problem: COPY.aboveMaximum(formatNaira(page.maxMinor)) };
  return { minor };
}

/** Everything on the form at once: the amount to give, and what is wrong, each in its own place. */
export function giveCheck(
  typed: GiveTyped,
  page: PublicGivingPage,
): { amountMinor: bigint | null; problems: GiveProblems } {
  const problems: GiveProblems = {};
  if (typed.categorySlug === null)
    problems.purpose = 'Choose what your gift is for.';
  const amount = amountOf(typed, page);
  if ('problem' in amount) problems.amount = amount.problem;
  const email = typed.email.trim();
  if (email && !EMAIL.test(email)) problems.email = COPY.emailInvalid;
  // Sharing is the email: a tick with none is refused, never silently dropped.
  else if (typed.shareContact && !email) problems.email = COPY.shareNeedsEmail;
  return { amountMinor: 'minor' in amount ? amount.minor : null, problems };
}

/** The line above the button, in place of "Check your gift": "Other" says nothing, so it is left out. */
export function giveWho(
  page: PublicGivingPage,
  category: PublicGivingCategory,
): { to: string; towards: string | null } {
  return {
    to: page.branch
      ? `${page.organisation.name}, ${page.branch.name}`
      : page.organisation.name,
    towards: category.slug === 'other' ? null : category.name,
  };
}

export interface GiveTrouble {
  title: string;
  words: string;
  tone: 'bad' | 'warn';
  /** Send it again, change something first, or nothing: it can't be given now. */
  next: 'again' | 'change' | 'stop';
}

/** A gift that didn't start, by the API's code. No money has been taken before the partner's page. */
export function giveTrouble(code: string, page: PublicGivingPage): GiveTrouble {
  const { name } = page.organisation;
  switch (code) {
    case 'GIVING_NOT_TAKING_GIFTS':
    case 'GIVING_ORGANISATION_NOT_FOUND':
    case 'NOT_FOUND':
      return {
        title: `${name} isn’t taking gifts now`,
        words: 'It changed while this page was open. No money was taken.',
        tone: 'warn',
        next: 'stop',
      };
    // The live payments hold, or nothing chosen yet to collect with: nobody is blamed.
    case 'GIVING_NOT_OPEN':
    case 'GIVING_COLLECTION_NOT_CHOSEN':
      return {
        title: 'Paying online isn’t open right now',
        words: 'No money was taken. Please try again later.',
        tone: 'warn',
        next: 'stop',
      };
    case 'GIVING_AMOUNT_TOO_SMALL':
    case 'GIVING_AMOUNT_TOO_LARGE':
    case 'GIVING_TOTAL_CHANGED':
      return {
        title: COPY.giveFailedTitle,
        words: giveRefusal(code, name, page),
        tone: 'bad',
        next: 'change',
      };
    default:
      return {
        title: COPY.giveFailedTitle,
        words: giveRefusal(code, name, page),
        tone: 'bad',
        next: 'again',
      };
  }
}

export interface GiftKey {
  key: string;
  /** What the key was made for. */
  of: string;
}

/** The API's idempotency key: kept while the gift is the same, made again once anything changes. */
export function giftKey(
  last: GiftKey | null,
  gift: object,
  make: () => string,
): GiftKey {
  const of = JSON.stringify(gift);
  return last?.of === of ? last : { key: make(), of };
}

/**
 * The large words on a giver's receipt. A gift says it is done only once the server has read it back
 * from the payment, and nothing here says why a gift is still being checked.
 */
export function giftWords(
  { status, organisation: { name } }: GiftReceipt,
  { stopped, online }: Record<'stopped' | 'online', boolean>,
): { title: string; words: string | null } {
  if (status === 'successful')
    return { title: RECEIPT.successTitle(name), words: null };
  if (status === 'failed')
    return { title: RECEIPT.failedTitle, words: RECEIPT.failedLine(name) };
  if (status === 'refunded')
    return { title: RECEIPT.refundedTitle, words: RECEIPT.refundedLine(name) };
  return {
    title: stopped ? 'Still checking' : RECEIPT.pendingTitle,
    words: !online
      ? 'We’ll carry on when you’re back online.'
      : stopped
        ? RECEIPT.stillChecking
        : RECEIPT.pendingNote,
  };
}
