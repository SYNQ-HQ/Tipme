// Moving an older account to You collect (board batch 50, owner 1 Jan 2027; ADR-0016's amendment). Staff
// offer it, a second person approves, and the person decides. An account that has taken money moves only with
// `collect_move_balances` on, and its money follows.

/** How long an offer stays open. */
export const COLLECT_MOVE_DAYS = 14;

const LAGOS_MS = 60 * 60 * 1000;
const DAY_MS = 24 * LAGOS_MS;

/** What someone is told is a day, so an offer ends as that day does in Lagos. */
export function collectMoveEnd(offeredAt: Date): {
  lastDay: string;
  endsAt: Date;
} {
  const last = Math.floor(
    (offeredAt.getTime() + LAGOS_MS) / DAY_MS + COLLECT_MOVE_DAYS,
  );
  return {
    lastDay: new Date(last * DAY_MS).toISOString().slice(0, 10),
    endsAt: new Date((last + 1) * DAY_MS - LAGOS_MS),
  };
}

/** The last day of an offer that ends then (`collectMoveEnd`). */
export const collectMoveLastDay = (endsAt: Date): string =>
  new Date(endsAt.getTime() + LAGOS_MS - 1).toISOString().slice(0, 10);

/** Why someone can't be offered a move, or can't take it up yet. Each is also an API error code. */
export const COLLECT_MOVE_BLOCKS = [
  'COLLECT_MOVE_HAS_TIPS',
  'COLLECT_MOVE_CANNOT_SEND',
  'COLLECT_MOVE_UNAVAILABLE',
  'COLLECT_MOVE_OFFERED',
  'COLLECT_MOVE_ENDED',
  'HAS_BALANCE',
  'BALANCE_BELOW_ZERO',
  'PAYMENT_IN_PROGRESS',
  'PAYOUT_IN_PROGRESS',
  'SHARE_IN_PROGRESS',
  'PRO_PAYMENT_IN_PROGRESS',
  'WITHDRAWAL_HOLD',
  'PAYMENT_SETUP_IN_PROGRESS',
  'RECOVERY_OPEN',
  'PAGE_SUSPENDED',
  'EMAIL_VERIFICATION_REQUIRED',
  'PROFILE_NOT_FOUND',
] as const;
export type CollectMoveBlock = (typeof COLLECT_MOVE_BLOCKS)[number];

const BLOCK_WORDS: Record<CollectMoveBlock, string> = {
  COLLECT_MOVE_HAS_TIPS: 'They have had tips on it, and that can’t move yet',
  COLLECT_MOVE_CANNOT_SEND:
    'They have money on it, and that account can’t send money yet',
  COLLECT_MOVE_UNAVAILABLE: 'Moves are closed right now',
  COLLECT_MOVE_OFFERED: 'They already have an offer',
  COLLECT_MOVE_ENDED: 'The offer has ended',
  HAS_BALANCE: 'They have money waiting',
  BALANCE_BELOW_ZERO: 'Their balance is below zero',
  PAYMENT_IN_PROGRESS: 'A tip to them is still being paid',
  PAYOUT_IN_PROGRESS: 'A withdrawal is on its way',
  SHARE_IN_PROGRESS: 'A business share is still moving',
  PRO_PAYMENT_IN_PROGRESS: 'A Pro payment isn’t settled yet',
  WITHDRAWAL_HOLD: 'Their withdrawals are on hold',
  PAYMENT_SETUP_IN_PROGRESS: 'Their payment setup is stuck mid-way',
  RECOVERY_OPEN: 'An account recovery is open',
  PAGE_SUSPENDED: 'Their page is suspended',
  EMAIL_VERIFICATION_REQUIRED: 'They have no confirmed email',
  PROFILE_NOT_FOUND: 'Their page is closed',
};

/** What staff read beside "Not now". */
export const collectMoveBlockWords = (code: string): string =>
  (BLOCK_WORDS as Record<string, string>)[code] ?? 'They can’t move yet';

/** What the person is told about waits and limits before they decide: the settings in force. */
export interface CollectMoveLimits {
  /** Hours a new tip waits once the allowance is used; 0 for none. */
  waitHours: number;
  /** Tips that wait for nothing, in kobo. */
  allowanceMinor: string;
  firstWithdrawalMinor: string;
  dailyMinor: string;
}

/** `GET /v1/me/collect/move`. */
export type CollectMoveView =
  | { state: 'none' }
  | {
      state: 'offered';
      id: string;
      /** The last day it can be taken up, in Lagos: `2027-01-15`. */
      lastDay: string;
      /** False when nobody can tip them today, so nothing is said of supporters leaving TipMe. */
      takingTips: boolean;
      blocked: CollectMoveBlock | null;
      limits: CollectMoveLimits;
    }
  /** The last offer lapsed or staff took it back. */
  | { state: 'ended' }
  | { state: 'done'; at: string };

export interface OpsOlderAccount {
  profileId: string;
  handle: string;
  name: string;
  /** Whether supporters can tip them today. */
  takingTips: boolean;
  /** Null when they can be offered a move, or have been. */
  blocked: CollectMoveBlock | null;
  offer: { id: string; offeredAt: string; lastDay: string } | null;
  /** Asked for, and waiting for a second person. */
  waiting: { requestId: string; askedAt: string } | null;
}

/** `GET /v1/ops/older-accounts`. */
export interface OpsOlderAccounts {
  /** The switch is on, and You collect with it. */
  open: boolean;
  total: number;
  rows: OpsOlderAccount[];
}
