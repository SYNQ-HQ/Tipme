// The redesigned Withdraw's words and choices (approved on the review board, 24 Dec 2026). Pure, so
// unit tested; every figure comes from the API or useWithdraw(). Relative imports only: node --test
// reads this file.
import type { WithdrawalRow } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import { codeRequestRefusal } from './email-code-words.ts';
import { dateOf, timeOf } from './lagos-time.ts';
import { sentIn } from './poster-withdraw-lower.ts';
import { WITHDRAW_TIMING } from './poster-withdraw.ts';

/** "25 Dec, 15:10", in Lagos. */
export const whenAt = (iso: string) => `${dateOf(iso)}, ${timeOf(iso)}`;

export const arrivesLine = (first: boolean) =>
  first ? 'Your first one can take a few hours' : WITHDRAW_TIMING;

/**
 * What the person typed, with commas once it is only digits ("20000" → "20,000"). Anything else
 * (a decimal point, a stray letter) is left as typed for the amount check to judge.
 */
export function groupDigits(text: string): string {
  const plain = text.replace(/[₦,\s]/g, '');
  if (!/^\d{1,12}$/.test(plain)) return text.replace(/^₦\s*/, '');
  return plain.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',');
}

/** What the sheet about one withdrawal says, only from the state the API reports. */
export type OutKind =
  'leaving' | 'way' | 'review' | 'paid' | 'partly' | 'failed' | 'reversed';

export function outKind(row: Pick<WithdrawalRow, 'state' | 'parts'>): OutKind {
  const parts = row.parts ?? [];
  const sent = parts.filter((part) => part.state === 'sent').length;
  if (parts.length > 1 && sent > 0 && sent < parts.length) return 'partly';
  switch (row.state) {
    case 'sent':
      return 'paid';
    case 'in_review':
      return 'review';
    case 'failed':
      return 'failed';
    case 'reversed':
      return 'reversed';
    case 'processing':
      return 'way';
    default:
      return 'leaving';
  }
}

/** Said wherever a failed withdrawal is, and nowhere else (test/withdraw-money-lines.test.mjs). */
export const BACK = 'Your money is back in your balance.';

/**
 * What a withdrawal put back in the balance: a failed payout's amount, or a split one's failed parts
 * (each released on its own). Null for anything else; a reversed one is never said to be back.
 */
export function backMinor(
  row: Pick<WithdrawalRow, 'state' | 'parts' | 'amountMinor'>,
): bigint | null {
  if (row.state === 'failed') return BigInt(row.amountMinor);
  const back = (row.parts ?? [])
    .filter((part) => part.state === 'failed')
    .reduce((sum, part) => sum + BigInt(part.amountMinor), BigInt(0));
  return back > BigInt(0) ? back : null;
}

/** Whose money it is: the reader's own, or a business's, which is never said to be theirs. */
export type Whose = 'you' | 'business';

/** What was sent and what came back of a split withdrawal; null while a part is anything else. */
export function settledParts(
  row: Pick<WithdrawalRow, 'parts'>,
): { sentMinor: bigint; backMinor: bigint } | null {
  const parts = row.parts ?? [];
  const sum = (state: string) =>
    parts
      .filter((part) => part.state === state)
      .reduce((all, part) => all + BigInt(part.amountMinor), BigInt(0));
  if (
    parts.length < 2 ||
    parts.some((part) => part.state !== 'sent' && part.state !== 'failed')
  )
    return null;
  return { sentMinor: sum('sent'), backMinor: sum('failed') };
}

export interface OutWords {
  /** The amount is said first when `amount` is true: "₦19,950 is on its way". */
  title: { amount: boolean; text: string };
  body: string;
  tag: { text: string; tone: 'wait' | 'bad' | 'good' };
}

/**
 * A failed payout is released back to the balance (withdraw-money-lines.test.mjs); a reversed one is
 * never said to be, as today.
 */
export function outWords(
  row: Pick<WithdrawalRow, 'state' | 'parts' | 'requestedAt' | 'paidAt'>,
  options: { first: boolean; whose?: Whose },
): OutWords {
  const took = sentIn(row.requestedAt, row.paidAt);
  const yours = options.whose !== 'business';
  const arriving = options.first
    ? 'First withdrawals can take a few hours.'
    : `${WITHDRAW_TIMING}.`;
  switch (outKind(row)) {
    case 'paid':
      return {
        title: {
          amount: true,
          text: yours ? 'reached your bank' : 'reached the bank',
        },
        body: took
          ? `Sent in ${took}.`
          : yours
            ? 'It’s in your bank account.'
            : 'It’s in the business’s account.',
        tag: { text: took ? `Sent in ${took}` : 'Sent', tone: 'good' },
      };
    case 'review':
      return {
        title: { amount: true, text: 'is being checked' },
        body: `Our payment partner is checking it. ${yours ? 'Your' : 'The'} money is safe.`,
        tag: { text: 'Being checked', tone: 'wait' },
      };
    case 'partly': {
      const settled = yours ? null : settledParts(row);
      return {
        title: { amount: false, text: 'Part of it was sent.' },
        body: settled
          ? `${formatNaira(settled.sentMinor)} was sent. ${formatNaira(settled.backMinor)} is back in the balance.`
          : 'Some of it was sent and some hasn’t been. Each payment is listed here.',
        tag: { text: 'Partly sent', tone: 'wait' },
      };
    }
    case 'failed':
      return {
        title: { amount: false, text: 'That didn’t go through.' },
        body: yours
          ? `${BACK} Check the account number, then try again.`
          : 'The money is back in the business’s balance. Check the account number, then try again.',
        tag: { text: 'Failed', tone: 'bad' },
      };
    case 'reversed':
      return {
        title: { amount: false, text: 'The payment was reversed.' },
        body: `${yours ? 'Your' : 'The business’s'} balance shows where the money is.`,
        tag: { text: 'Reversed', tone: 'bad' },
      };
    case 'way':
      return {
        title: { amount: true, text: 'is on its way' },
        body: arriving,
        tag: { text: 'On its way', tone: 'wait' },
      };
    default:
      return {
        title: { amount: true, text: 'is leaving TipMe' },
        body: arriving,
        tag: { text: 'Leaving TipMe', tone: 'wait' },
      };
  }
}

export interface OutStep {
  label: string;
  small: string;
  state: 'done' | 'next' | 'bad';
}

/** The three steps under a withdrawal: leaving TipMe, on its way, landed. */
export function outSteps(
  row: Pick<WithdrawalRow, 'state' | 'parts' | 'requestedAt' | 'paidAt'>,
  whose: Whose = 'you',
): OutStep[] {
  const kind = outKind(row);
  const yours = whose === 'you';
  const parts = row.parts ?? [];
  const went = parts.filter((part) => part.state === 'sent').length;
  const paid = kind === 'paid';
  const bad = kind === 'failed' || kind === 'reversed';
  const second: Record<OutKind, string> = {
    leaving: 'Next',
    way: 'With the bank now',
    review: yours
      ? 'We’ll tell you when it’s done'
      : 'With our payment partner',
    partly: yours
      ? 'Some payments went through'
      : `${went} of ${parts.length} payments went through`,
    paid: 'Sent',
    failed: 'Stopped',
    reversed: 'Sent back',
  };
  return [
    { label: 'Leaving TipMe', small: whenAt(row.requestedAt), state: 'done' },
    {
      label: kind === 'review' ? 'Being checked' : 'On its way',
      small: second[kind],
      state: paid ? 'done' : bad ? 'bad' : 'next',
    },
    {
      label: 'Landed',
      small: paid
        ? !yours
          ? 'In the business’s account'
          : row.paidAt
            ? whenAt(row.paidAt)
            : 'In your bank account'
        : 'Not yet',
      state: paid ? 'done' : 'next',
    },
  ];
}

/* ---------- the withdrawal PIN (ADR-0017) ---------- */

/** `GET /v1/me/withdrawal-pin`, as far as this file needs it. */
export interface PinState {
  required: boolean;
  set: boolean;
  locked: boolean;
  triesLeft: number;
  withdrawalsFrom: string | null;
  resetFrom: string | null;
}

export type PinGate = 'open' | 'intro' | 'lock' | 'wait';

/** What stands before the amount: nothing, setting a first PIN, the lock, or the 24-hour wait. */
export function pinGate(pin: PinState | null, now: Date): PinGate {
  if (!pin?.required) return 'open';
  if (!pin.set) return 'intro';
  if (pin.locked) return 'lock';
  if (pin.withdrawalsFrom && Date.parse(pin.withdrawalsFrom) > now.getTime())
    return 'wait';
  return 'open';
}

export const wrongPinWords = (triesLeft: number | undefined) =>
  triesLeft === undefined
    ? 'That PIN isn’t right.'
    : `That PIN isn’t right. ${triesLeft === 1 ? '1 try' : `${triesLeft} tries`} left.`;

/** Until when a PIN can't be replaced, after the sign-in email changed; null when it can be now. */
export function pinHeldWords(pin: PinState | null, now: Date): string | null {
  if (!pin?.set || !pin.resetFrom || Date.parse(pin.resetFrom) <= now.getTime())
    return null;
  return `You changed your sign-in email recently, so your PIN can’t be changed until ${whenAt(pin.resetFrom)}.`;
}

/**
 * Whether a PIN save that seemed to fail had landed: the state before it, and the state read after.
 * Saving again would count as replacing the PIN and start the 24-hour wait.
 */
export const pinSaveLanded = (
  before: PinState | null,
  after: PinState,
): boolean =>
  before !== null &&
  ((!before.set && after.set) ||
    (before.locked && !after.locked) ||
    (after.withdrawalsFrom !== null &&
      after.withdrawalsFrom !== before.withdrawalsFrom));

/** A refused code request or PIN, in words. */
export function pinSetWords(result: {
  code: string;
  retryAfterSeconds?: number;
  availableFrom?: string;
}): string {
  const limited = codeRequestRefusal(result);
  if (limited) return limited;
  switch (result.code) {
    case 'CODE_INVALID':
      return 'That code isn’t right or has expired. Check it, or ask for a new one.';
    case 'CODE_EXPIRED':
      return 'That code has expired. Ask for a new one.';
    case 'WITHDRAWAL_PIN_TOO_EASY':
      return 'That PIN is too easy to guess. Try another.';
    case 'WITHDRAWAL_PIN_HELD':
      return result.availableFrom
        ? `You changed your sign-in email recently, so your PIN can’t be changed until ${whenAt(result.availableFrom)}.`
        : 'You changed your sign-in email recently, so your PIN can’t be changed yet.';
    case 'EMAIL_VERIFICATION_REQUIRED':
      return 'Confirm your email in Settings first. We send the code there.';
    case 'RATE_LIMITED':
      return 'Too many tries. Wait a minute, then try again.';
    default:
      return 'That didn’t work. Check your connection and try again.';
  }
}
