import type { PayoutBank } from '@tipme/contracts';

/** What one read of the bank list came to. */
export interface PayoutBanksAnswer {
  banks: PayoutBank[] | null;
  failed: boolean;
}

/**
 * The bank list as the add-bank form needs it: loading (no banks, not failed), loaded, or failed.
 * `retrying` is a failed list being read again: it stays "failed" on screen (so Try again keeps
 * its place and the keyboard focus on it) until the new answer comes.
 */
export interface PayoutBanksState extends PayoutBanksAnswer {
  retrying: boolean;
}

/** Loading: nothing yet, nothing wrong. */
export const payoutBanksStart: PayoutBanksState = {
  banks: null,
  failed: false,
  retrying: false,
};

type Reader = (
  path: string,
) => Promise<
  { ok: true; data: PayoutBank[] } | { ok: false; [key: string]: unknown }
>;

/** Reads `GET /v1/payout-banks`; any failure is `failed`, never left as loading for ever. */
export async function readPayoutBanks(
  read: Reader,
): Promise<PayoutBanksAnswer> {
  const result = await read('/v1/payout-banks');
  return result.ok
    ? { banks: result.data, failed: false }
    : { banks: null, failed: true };
}

export type PayoutBanksAction =
  { type: 'retry' } | { type: 'answered'; answer: PayoutBanksAnswer };

export function payoutBanksReducer(
  state: PayoutBanksState,
  action: PayoutBanksAction,
): PayoutBanksState {
  if (action.type === 'answered') return { ...action.answer, retrying: false };
  // Only a failed list is tried again; the old failure stays on screen while it is read.
  return state.failed && !state.retrying ? { ...state, retrying: true } : state;
}

/** What the form draws where the bank picker goes. */
export type BankListSlot =
  | { kind: 'list'; banks: PayoutBank[] }
  | { kind: 'failed'; retrying: boolean }
  | { kind: 'loading' };

export function bankListSlot(state: PayoutBanksState): BankListSlot {
  if (state.banks) return { kind: 'list', banks: state.banks };
  return state.failed
    ? { kind: 'failed', retrying: state.retrying }
    : { kind: 'loading' };
}
