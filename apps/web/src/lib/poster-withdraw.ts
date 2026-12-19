// The poster Withdraw's decisions (plan 2026-12-12-dashboard-withdraw-fidelity): pure, so they are
// unit tested, and taken from today's Withdraw page (withdraw-view.tsx) without changing its rules.
import type { WithdrawalRow } from '@tipme/contracts';
import {
  FIRST_WITHDRAWAL_COPY,
  WITHDRAW_SPLIT_COPY,
} from '@tipme/contracts/copy';
import { formatNaira } from './demo-amount.ts';
import { OFFLINE_WITHDRAW } from './poster-home.ts';
import { TOO_SMALL } from './withdraw-state.ts';

/** The chip above the heading (DESIGN §12; plan flag F6: the owner confirms one arrival story). */
export const WITHDRAW_TIMING = 'Usually within about 30 minutes';

/** Which part of the poster Withdraw shows. */
export type PosterWithdrawPhase =
  | 'failed'
  | 'loading'
  | 'collect-bank'
  | 'collect-coming'
  | 'amount'
  | 'blocked';

/**
 * Today's Withdraw page decides what it shows by early returns, in this order: the balance failed to
 * load; the You collect read failed (never today's screen for a collect recipient); still loading;
 * adding a collect bank; collect money on its way (never waits for the quote); the quote still
 * loading; a ready quote with money to send; anything else says why nothing can go.
 */
export function posterWithdrawPhase(input: {
  balanceFailed: boolean;
  collectFailed: boolean;
  summaryRead: boolean;
  collectKnown: boolean;
  collecting: boolean;
  collectComing: boolean;
  quoteSettled: boolean;
  readyWithMoney: boolean;
}): PosterWithdrawPhase {
  if (input.balanceFailed || input.collectFailed) return 'failed';
  if (!input.summaryRead || !input.collectKnown) return 'loading';
  if (input.collecting) return 'collect-bank';
  if (input.collectComing) return 'collect-coming';
  if (!input.quoteSettled) return 'loading';
  return input.readyWithMoney ? 'amount' : 'blocked';
}

/**
 * Whether the money actions (Continue, the circle, the hold bar, add-bank, check again) can be
 * used. Offline they wait and say why in Home's words; the last data stays on the page.
 */
export function withdrawActions(input: {
  online: boolean;
  phase: PosterWithdrawPhase;
}): { enabled: boolean; reason: string | null } {
  if (!input.online) return { enabled: false, reason: OFFLINE_WITHDRAW };
  return { enabled: true, reason: null };
}

/** The chip: a first withdrawal takes longer (FIRST_WITHDRAWAL_COPY), else the §12 line. */
export function withdrawChip(firstNote: string | null): string {
  return firstNote ? FIRST_WITHDRAWAL_COPY.processing : WITHDRAW_TIMING;
}

// ₦50 and ₦500 in kobo. The web app targets ES2017 (no BigInt literals), hence BigInt().
const FIFTY = BigInt(5_000);
const STEP = 50_000;

/**
 * The quick amounts (reference `wpct`, plan flag F11): 25% and 50% floored to ₦50, offered only when
 * above nothing, at least the smallest withdrawal and less than everything; "All of it" is what
 * can go now (today's "Everything").
 */
export function quickAmounts(
  withdrawable: bigint,
  minimum: bigint,
): { label: '25%' | '50%' | 'All of it'; minor: bigint }[] {
  const zero = BigInt(0);
  if (withdrawable <= zero) return [];
  const out: { label: '25%' | '50%' | 'All of it'; minor: bigint }[] = [];
  for (const [label, quarters] of [
    ['25%', 1],
    ['50%', 2],
  ] as const) {
    const raw = (withdrawable * BigInt(quarters)) / BigInt(4);
    const minor = (raw / FIFTY) * FIFTY;
    if (minor > zero && minor >= minimum && minor < withdrawable)
      out.push({ label, minor });
  }
  out.push({ label: 'All of it', minor: withdrawable });
  return out;
}

/** The hold circle (reference wireCircle): 2.6 s to fill, after a 230 ms press that is a tap. */
export const CIRCLE_MS = 2600;
export const CIRCLE_DELAY_MS = 230;

/** The circle's amount at `progress`: ₦500 steps on a 1.6 curve, everything when full. */
export function circleAmount(progress: number, withdrawable: bigint): bigint {
  if (progress >= 1) return withdrawable;
  const p = Math.max(0, progress);
  const steps = Math.round((Math.pow(p, 1.6) * Number(withdrawable)) / STEP);
  const minor = BigInt(steps) * BigInt(STEP);
  if (minor < BigInt(0)) return BigInt(0);
  return minor > withdrawable ? withdrawable : minor;
}

/** The amount field's line when nothing is wrong. */
export const AMOUNT_HINT = 'Choose how much to withdraw.';

/**
 * The line under the chips (reference #wHint): a refusal first, then an amount over what can go,
 * then today's "Too small" once checked, else a neutral line. `bad` turns it red.
 */
export function amountHint(input: {
  chosen: bigint | null;
  withdrawable: bigint;
  available: bigint;
  tooSmallShown: boolean;
  error: string;
}): { text: string; bad: boolean } {
  if (input.error) return { text: input.error, bad: true };
  if (input.chosen !== null && input.chosen > input.withdrawable)
    return {
      text:
        input.withdrawable === input.available
          ? `That’s more than your balance of ${formatNaira(input.withdrawable)}.`
          : `That’s more than the ${formatNaira(input.withdrawable)} you can withdraw now.`,
      bad: true,
    };
  if (input.tooSmallShown) return { text: TOO_SMALL, bad: true };
  // The total's ready line already says what can go (flow fixes #9): a neutral line here, never
  // the same sentence twice (fix round 1, M1). Refusals keep this place.
  return { text: AMOUNT_HINT, bad: false };
}

/** The giant field's width in em (reference fitAmt): it grows with the digits. */
export function amountWidthEm(text: string): number {
  return Math.max(2, text.length * 0.6 + 0.3);
}

/** The confirm sheet's hold bar (reference withdrawReview): 1.1 s. */
export const WITHDRAW_HOLD_MS = 1100;

export type ConfirmRow = {
  label: string;
  value: { minor: bigint } | { text: string };
  /** The balance (what is left): hidden with Hide balance on, as it tells the balance (G2 round 2). */
  balance?: true;
};

/**
 * The confirm sheet's rows (reference withdrawReview's .kv, with today's summary figures): where it
 * goes, when, the fee ("Free" only when TipMe pays, as today's summary says it), what arrives and
 * what is left. Not shown: the name on the account (plan flag F1).
 */
export function confirmRows(input: {
  bank: string;
  /** The account holder's name when one is stored: the reference's "Name on account" row. */
  holder?: string | null;
  arrives: string;
  feeMinor: bigint;
  feePaidBy: 'user' | 'tipme';
  receiveMinor: bigint;
  leftMinor: bigint;
}): ConfirmRow[] {
  return [
    { label: 'To', value: { text: input.bank } },
    ...(input.holder?.trim()
      ? [
          {
            label: 'Name on account',
            value: { text: input.holder.trim() },
          },
        ]
      : []),
    { label: 'Arrives', value: { text: input.arrives } },
    {
      label: 'Transfer fee',
      value:
        input.feePaidBy === 'tipme'
          ? { text: 'Free' }
          : { minor: input.feeMinor },
    },
    { label: 'You’ll receive', value: { minor: input.receiveMinor } },
    {
      label: 'Left in your balance',
      value: { minor: input.leftMinor },
      balance: true,
    },
  ];
}

/** The money act's beats (MOTION §4), each only from what the API says about the withdrawal. */
export type ActBeat =
  'leaving' | 'way' | 'checking' | 'landed' | 'partial' | 'failed' | 'reversed';

/** The act holds "Leaving TipMe" this long after it opens (a timer may delay a beat, never cause one). */
export const LEAVING_MS = 2500;

/**
 * Where the money is, from the withdrawal's row in the list (re-read live on withdrawals.changed)
 * or, before the row is listed, the request's own answer. Anything unknown is still leaving.
 */
export function beatOf(
  row:
    | (Pick<WithdrawalRow, 'state'> & Partial<Pick<WithdrawalRow, 'parts'>>)
    | null,
  requestStatus: string | null = null,
): ActBeat {
  if (row)
    switch (row.state) {
      case 'processing':
        return 'way';
      case 'in_review':
        return 'checking';
      case 'sent':
        // A split request is "sent" once every part not failed is: with a failed part, only some
        // of it landed (review I2), so it is never said to have landed in full.
        return row.parts?.some((part) => part.state === 'failed')
          ? 'partial'
          : 'landed';
      case 'failed':
        return 'failed';
      case 'reversed':
        return 'reversed';
      default:
        return 'leaving';
    }
  switch (requestStatus) {
    case 'PROCESSING':
      return 'way';
    case 'PAID':
      return 'landed';
    case 'FAILED':
      return 'failed';
    case 'REVERSED':
      return 'reversed';
    default:
      return 'leaving';
  }
}

const FINAL: readonly ActBeat[] = ['landed', 'partial', 'failed', 'reversed'];

/**
 * The beat to show next: an ending stays (a stale read never takes it back), the act never goes
 * back to leaving, and otherwise it follows the real beat (on its way and being checked both ways).
 */
export function nextBeat(shown: ActBeat, real: ActBeat): ActBeat {
  if (FINAL.includes(shown)) return shown;
  if (real === 'leaving') return shown;
  return real;
}

/**
 * The act's words per beat (the skill's money act). The receipt-email clause is said only when
 * receiptEmailed (a verified email): a person who signs in by phone has none. Only a failed
 * withdrawal says the money is back in the balance: a failed payout is released (money-safety
 * proofs), a reversed one isn't said to be.
 */
export function actWords(
  beat: ActBeat,
  o: {
    amount: string;
    receive: string;
    bank: string;
    /** The receipt email really goes to this account (a verified email): the Landed line says so. */
    receiptEmailed?: boolean;
    /**
     * The held act (reference holdAct): a withdrawal that was being checked, played when it is
     * released. "On hold" while checked, "Released" when it moves on; the endings are the same.
     */
    held?: boolean;
  },
): { title: string; say: string; stamp: 'LANDED' | null; dark: boolean } {
  if (o.held && beat === 'checking')
    return {
      title: 'On hold',
      say: 'Our payment partner is checking it. Your money is safe.',
      stamp: null,
      dark: false,
    };
  if (o.held && beat === 'way')
    return {
      title: 'Released',
      say: 'Check passed. It’s on its way to your bank.',
      stamp: null,
      dark: false,
    };
  switch (beat) {
    case 'way':
      return {
        title: 'On its way',
        say: `Out of TipMe and heading to ${o.bank}.`,
        stamp: null,
        dark: false,
      };
    case 'checking':
      return {
        title: 'Being checked',
        say: 'Our payment partner is checking it.',
        stamp: null,
        dark: false,
      };
    case 'landed':
      return {
        title: 'Landed.',
        say: o.receiptEmailed
          ? `${o.receive} is in your bank. We’ve emailed you the receipt.`
          : `${o.receive} is in your bank.`,
        stamp: 'LANDED',
        dark: true,
      };
    case 'partial':
      return {
        title: WITHDRAW_SPLIT_COPY.partlySent,
        say: 'Some of it was sent and some didn’t go through. Your withdrawals below show each part.',
        stamp: null,
        dark: true,
      };
    case 'failed':
      return {
        title: 'That didn’t go through.',
        say: 'Your money is back in your balance.',
        stamp: null,
        dark: true,
      };
    case 'reversed':
      return {
        title: 'That didn’t go through.',
        say: 'The payment was reversed. Your balance shows where the money is.',
        stamp: null,
        dark: true,
      };
    default:
      return {
        title: 'Leaving TipMe',
        say: 'Hold tight. Your money is on the move.',
        stamp: null,
        dark: false,
      };
  }
}
