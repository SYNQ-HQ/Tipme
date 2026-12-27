import type {
  OrganisationSettlement,
  OrganisationWithdrawalRow,
  WithdrawalQuoteResponse,
} from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import type { BankCardState } from './giving/settlement-bank.ts';
import { dateOf, dayKey, timeOf } from './lagos-time.ts';
import type { TagTone } from './redesign-tips.ts';

// Words and rules for the redesigned Giving Money (batch 9, approved 27 Dec 2026). Pure, so unit
// tested. Relative imports only: node --test reads this file. Every amount is the API's: no fee is
// worked out here.

type Totals = Extract<
  OrganisationSettlement,
  { scope: 'organisation' }
>['totals'];
type Said = { title: string; words: string };

/** What was given and hasn't reached the bank: not ready yet, ready, and on its way. */
export const stillToCome = ({ pending }: Totals): bigint =>
  BigInt(pending.heldMinor) +
  BigInt(pending.inAccountMinor) +
  BigInt(pending.inWithdrawalMinor);

/** Everything since the first gift. The API promises that it adds up. */
export function sinceStart(
  totals: Totals,
): { label: string; minor: string; less: boolean }[] {
  const row = (label: string, minor: string, less: boolean) => ({
    label,
    minor,
    less,
  });
  return [
    row('Given', totals.givenMinor, false),
    row('TipMe’s fees on gifts', totals.giftFeesMinor, true),
    row('Withdrawal fees', totals.withdrawalFeesMinor, true),
    row('Paid to your bank', totals.paidOutMinor, true),
    row('Still to come', stillToCome(totals).toString(), false),
  ];
}

/** "tomorrow, 14:05", in Lagos. */
export function startsAt(until: string, now: number): string {
  const day = (ms: number) => dayKey(new Date(ms).toISOString());
  const on = dayKey(until);
  if (on === day(now)) return `today, ${timeOf(until)}`;
  if (on === day(now + 86_400_000)) return `tomorrow, ${timeOf(until)}`;
  return `${dateOf(until)}, ${timeOf(until)}`;
}

/** What withdrawals wait for at the bank on file; null when nothing, or with no bank. */
export function bankNote(bank: BankCardState, now: number): Said | null {
  switch (bank.kind) {
    case 'checking':
      return {
        title: 'We’re checking the name on your bank',
        words:
          'The name is close to your registered name, so we’re taking a closer look. Withdrawals wait until we’re done.',
      };
    case 'settingUp':
      return {
        title: 'Your bank is being set up',
        // Not that withdrawals wait: another account of theirs may be ready, and the quote says.
        words: 'We’ll tell you here once it’s ready.',
      };
    case 'held':
      return {
        title: `Withdrawals start ${startsAt(bank.until, now)}`,
        words:
          'A new bank account waits 24 hours, in case it wasn’t you who changed it. Gifts keep coming in.',
      };
    default:
      return null;
  }
}

const IN_REVIEW = 'A withdrawal is being checked by our payment partner.';

/** Why nothing can be withdrawn now; null when something can. No answer is never a yes. */
export function cantWithdraw(
  quote: WithdrawalQuoteResponse | null,
): Said | null {
  const said = stopOf(quote);
  return said && quote?.inReview
    ? { ...said, words: `${said.words} ${IN_REVIEW}` }
    : said;
}

function stopOf(quote: WithdrawalQuoteResponse | null): Said | null {
  switch (quote?.state) {
    case 'ready': {
      const most = BigInt(quote.withdrawableMinor);
      const ready = BigInt(quote.ledgerMinor);
      if (ready === BigInt(0) && most === BigInt(0))
        return {
          title: 'Nothing to withdraw yet',
          words: 'Gifts show here once they’re ready.',
        };
      const fee =
        quote.feePaidBy === 'user' ? BigInt(quote.feeMinor) : BigInt(0);
      if (most > fee) return null;
      return ready > most
        ? {
            title: 'It can’t go right now',
            words: `You have ${formatNaira(ready)} ready, but none of it can go yet. There’s a limit for each day, and some gifts take longer. Try again later or tomorrow.`,
          }
        : {
            title: 'Not enough to withdraw yet',
            words: `You have ${formatNaira(most)}. ${belowFee(fee)}`,
          };
    }
    case 'setup_needed':
      return {
        title: 'Your account is still being set up',
        words: 'Withdrawals start once it’s ready.',
      };
    case 'no_destination':
      return {
        title: 'Add your bank account first',
        words: 'Withdrawals go to it.',
      };
    case 'destination_pending':
      return {
        title: 'Your bank account is being checked',
        words: 'Withdrawals start once that’s done.',
      };
    case 'paused':
      return quote.reason === 'switched_off'
        ? {
            title: 'Withdrawals are paused for now',
            words: 'Your money is safe. Try again later.',
          }
        : {
            title: 'Withdrawals are paused while we check something',
            words:
              'Your money is safe. Write to support@usetipme.xyz with any question.',
          };
    default:
      return {
        title: 'We can’t check your balance right now',
        words: 'Try again in a few minutes.',
      };
  }
}

const belowFee = (fee: bigint) =>
  `That isn’t more than the ${formatNaira(fee)} bank transfer fee.`;

/** What to know under the amount: why less than all that is ready can go, and what is in review. */
export function whyLess(
  quote: Extract<WithdrawalQuoteResponse, { state: 'ready' }>,
): string {
  const less = BigInt(quote.withdrawableMinor) < BigInt(quote.ledgerMinor);
  return [
    less &&
      (quote.partial || quote.bankDetailsNeeded
        ? 'The rest can’t go right now.'
        : 'Your first withdrawal, and each day’s, has a limit.'),
    quote.inReview && IN_REVIEW,
  ]
    .filter(Boolean)
    .join(' ');
}

/** A withdrawal asked for whose answer never came: asked again, it must be the same request. */
export type KeptRequest = {
  key: string;
  amountMinor: string;
  feePaidBy: 'user' | 'tipme';
};

export const sameRequest = (
  kept: KeptRequest | null,
  amountMinor: string,
  feePaidBy: KeptRequest['feePaidBy'],
): kept is KeptRequest =>
  kept?.amountMinor === amountMinor && kept.feePaidBy === feePaidBy;

/** Whether the list has it now, so the next is a new one. `known`: what it had before; null, unread. */
export const hasArrived = (
  kept: KeptRequest,
  rows: Pick<
    OrganisationWithdrawalRow,
    'groupId' | 'amountMinor' | 'feeMinor'
  >[],
  known: ReadonlySet<string> | null,
): boolean =>
  known !== null &&
  rows.some(
    (row) =>
      !known.has(row.groupId) &&
      [
        BigInt(row.amountMinor),
        BigInt(row.amountMinor) + BigInt(row.feeMinor),
      ].includes(BigInt(kept.amountMinor)),
  );

/** What is wrong with the amount as it is typed; '' for nothing, or nothing typed. */
export function amountProblem(
  chosen: bigint | null,
  {
    most,
    ready,
    fee,
  }: {
    /** The most that can go now: a first withdrawal and each day have a limit. */
    most: bigint;
    /** All that is ready. */
    ready: bigint;
    /** What the organisation pays to send it; 0 when TipMe does. */
    fee: bigint;
  },
): string {
  if (chosen === null) return '';
  if (chosen > most)
    return most < ready
      ? `You can withdraw up to ${formatNaira(most)} now.`
      : `You have ${formatNaira(most)} ready.`;
  return fee > BigInt(0) && chosen <= fee ? belowFee(fee) : '';
}

/** Where a withdrawal is: its tag in the list, and its sheet's heading and words. */
export function wentWords(status: OrganisationWithdrawalRow['status']): {
  tag: { text: string; tone: TagTone } | null;
  title: string;
  words: string;
} {
  switch (status) {
    case 'on_the_way':
      return {
        tag: { text: 'On its way', tone: 'wait' },
        title: 'On its way',
        words: 'We’ll tell you when it lands.',
      };
    case 'paid':
      return { tag: null, title: 'Paid to your bank', words: '' };
    case 'part_paid':
      return {
        tag: { text: 'Part came back', tone: 'wait' },
        title: 'Part of it came back',
        words: 'What the bank didn’t take is back in your balance.',
      };
    case 'failed':
      return {
        tag: { text: 'Came back', tone: 'bad' },
        title: 'It came back',
        words:
          'The bank didn’t take it, so it’s back in your balance. You can try again.',
      };
  }
}
