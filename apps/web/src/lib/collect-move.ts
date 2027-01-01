// Moving an older account to You collect (board batch 50, approved 1 Jan 2027), behind collect_moves: the
// words and choices of the offer, and of the staff list. Every figure is the API's. Relative imports
// only: node --test reads this file.
import {
  collectMoveBlockWords,
  type CollectMoveLimits,
  type CollectMoveView,
  type OpsOlderAccount,
} from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import type { AttentionItem } from './owner-attention.ts';

export const COLLECTING = '/dashboard/collecting';
const HOME = { label: 'Go to Home', href: '/dashboard' };

const isOpen = (
  move: CollectMoveView | null,
): move is Extract<CollectMoveView, { state: 'offered' }> =>
  move?.state === 'offered' && move.blocked === null;

/** For someone nobody can tip today. */
const START = {
  title: 'Start taking tips on your page',
  body: 'Add your bank account and supporters can pay there.',
};

export interface MoveOffer {
  id: string;
  takingTips: boolean;
  title: string;
  body: string;
}

/** Home's card, unless this browser put this very offer away. The email's link still opens it. */
export function moveOffer(
  move: CollectMoveView | null,
  putAway: string | null,
): MoveOffer | null {
  if (!isOpen(move) || move.id === putAway) return null;
  const { id, takingTips } = move;
  return {
    id,
    takingTips,
    ...(takingTips
      ? {
          title: 'Let supporters pay right on your page',
          body: 'It’s the easier way to get tipped.',
        }
      : START),
  };
}

/**
 * The payment step of someone nobody can tip: while they hold an offer, that is the way to take tips, so
 * Home never asks them to finish the older account instead.
 */
export function paymentToDo(
  payment: AttentionItem,
  move: CollectMoveView | null,
): AttentionItem {
  if (!isOpen(move) || move.takingTips) return payment;
  return {
    ...payment,
    ...START,
    action: { href: COLLECTING, label: 'See how' },
  };
}

/**
 * The bank Home speaks of. For that same person it says nothing of the older account's: the offer asks for
 * a bank, and a second "Add your bank" would lead to the account they are leaving.
 */
export const bankToSay = <Bank>(
  bank: Bank | null,
  move: CollectMoveView | null,
): Bank | null => (isOpen(move) && !move.takingTips ? null : bank);

export const moveReasons = (
  takingTips: boolean,
): { title: string; body: string }[] => [
  takingTips
    ? {
        title: 'Easier to tip you',
        body: 'Supporters pay on TipMe. They’re no longer sent to another site.',
      }
    : {
        title: 'Start taking tips',
        body: 'Nobody can tip you yet. Add your bank account and they can.',
      },
  {
    title: takingTips ? 'Your page keeps taking tips' : 'No more waiting',
    body: 'It won’t stop when your account needs more details.',
  },
  {
    title: 'Nothing to redo',
    body: 'Same page, link and QR code. Same balance, same fee.',
  },
];

/** What waits and how much can go, before they decide. */
export function moveLimitLine(limits: CollectMoveLimits): string {
  const hours = `${limits.waitHours} ${limits.waitHours === 1 ? 'hour' : 'hours'}`;
  const arrive =
    limits.waitHours === 0
      ? 'New tips arrive straight away.'
      : BigInt(limits.allowanceMinor) > BigInt(0)
        ? `New tips arrive after ${hours}, and the first ${formatNaira(limits.allowanceMinor)} straight away.`
        : `New tips arrive after ${hours}.`;
  return `${arrive} Withdraw up to ${formatNaira(limits.firstWithdrawalMinor)} the first time, then ${formatNaira(limits.dailyMinor)} a day.`;
}

export type MoveScreen =
  'loading' | 'none' | 'offer' | 'form' | 'blocked' | 'ended' | 'moved';

/** What stops it is said at once, in place of a form that can't be sent. */
export function moveScreen(
  move: CollectMoveView | null,
  settingUp: boolean,
): MoveScreen {
  if (!move) return 'loading';
  if (move.state === 'done') return 'moved';
  if (move.state !== 'offered') return move.state;
  if (move.blocked)
    return move.blocked === 'COLLECT_MOVE_ENDED' ? 'ended' : 'blocked';
  return settingUp ? 'form' : 'offer';
}

/** Why it can't be set up yet, for the person it was offered to. */
export function moveBlockedWords(code: string): {
  body: string;
  action: { label: string; href: string };
} {
  switch (code) {
    case 'PAYOUT_IN_PROGRESS':
      return {
        body: 'You have a withdrawal on its way. Come back once it has landed.',
        action: { label: 'See my withdrawals', href: '/dashboard/withdraw' },
      };
    case 'PAYMENT_IN_PROGRESS':
      return {
        body: 'A tip to you is still being paid. Come back in a little while.',
        action: HOME,
      };
    case 'EMAIL_VERIFICATION_REQUIRED':
      return {
        body: 'Confirm your email first, then come back.',
        action: {
          label: 'Confirm my email',
          href: '/dashboard/settings#contact',
        },
      };
    default:
      return {
        body: 'This can’t be set up right now. Your page works as it did.',
        action: HOME,
      };
  }
}

/** Kept in this browser: the offer that was put away, and a move finished in this visit. */
export const MOVE_PUT_AWAY = 'tm-collect-move-away';
export const MOVE_FINISHED = 'tm-collect-move-finished';

const day = (key: string) =>
  new Date(key).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Lagos',
  });

/** One person on Ops → Older accounts. `can` is the only one with "Offer a move". */
export function olderAccountLine(row: OpsOlderAccount): {
  kind: 'can' | 'waiting' | 'offered' | 'not_now';
  text: string;
} {
  if (row.offer)
    return {
      kind: 'offered',
      text: `Offered ${day(row.offer.offeredAt)}, ends ${day(row.offer.lastDay)}`,
    };
  if (row.waiting)
    return { kind: 'waiting', text: 'Waiting for a second person' };
  if (row.blocked) {
    const why = collectMoveBlockWords(row.blocked);
    return {
      kind: 'not_now',
      text: `Not now: ${why.charAt(0).toLowerCase()}${why.slice(1)}`,
    };
  }
  return {
    kind: 'can',
    text: row.takingTips ? 'Can move' : 'Can move. Nobody can tip them yet',
  };
}
