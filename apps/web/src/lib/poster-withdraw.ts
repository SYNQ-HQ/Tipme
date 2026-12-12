// The poster Withdraw's decisions (plan 2026-12-12-dashboard-withdraw-fidelity): pure, so they are
// unit tested, and taken from today's Withdraw page (withdraw-view.tsx) without changing its rules.
import { FIRST_WITHDRAWAL_COPY } from '@tipme/contracts/copy';
import { formatNaira } from './demo-amount.ts';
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

/**
 * The line under the chips (reference #wHint): a refusal first, then an amount over what can go,
 * then today's "Too small" once checked, else what is available. `bad` turns it red.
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
  return { text: `Available: ${formatNaira(input.available)}`, bad: false };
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
};

/**
 * The confirm sheet's rows (reference withdrawReview's .kv, with today's summary figures): where it
 * goes, when, the fee ("Free" only when TipMe pays, as today's summary says it), what arrives and
 * what is left. Not shown: the name on the account (plan flag F1).
 */
export function confirmRows(input: {
  bank: string;
  arrives: string;
  feeMinor: bigint;
  feePaidBy: 'user' | 'tipme';
  receiveMinor: bigint;
  leftMinor: bigint;
}): ConfirmRow[] {
  return [
    { label: 'To', value: { text: input.bank } },
    { label: 'Arrives', value: { text: input.arrives } },
    {
      label: 'Transfer fee',
      value:
        input.feePaidBy === 'tipme'
          ? { text: 'Free' }
          : { minor: input.feeMinor },
    },
    { label: 'You’ll receive', value: { minor: input.receiveMinor } },
    { label: 'Left in your balance', value: { minor: input.leftMinor } },
  ];
}
