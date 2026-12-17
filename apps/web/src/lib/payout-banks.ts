import type { PayoutBank } from '@tipme/contracts';

/** The bank list as the add-bank form needs it: loading (both empty), loaded, or failed. */
export interface PayoutBanksState {
  banks: PayoutBank[] | null;
  failed: boolean;
}

/** Loading: nothing yet, nothing wrong. Where a first read and every "Try again" begin. */
export const payoutBanksStart: PayoutBanksState = {
  banks: null,
  failed: false,
};

type Reader = (
  path: string,
) => Promise<
  { ok: true; data: PayoutBank[] } | { ok: false; [key: string]: unknown }
>;

/** Reads `GET /v1/payout-banks`; any failure is `failed`, never left as loading for ever. */
export async function loadPayoutBanks(read: Reader): Promise<PayoutBanksState> {
  const result = await read('/v1/payout-banks');
  return result.ok
    ? { banks: result.data, failed: false }
    : { banks: null, failed: true };
}

/** What the form draws where the bank picker goes. */
export function bankListSlot(
  banks: PayoutBank[] | null,
  failed: boolean,
): 'list' | 'failed' | 'loading' {
  if (banks) return 'list';
  return failed ? 'failed' : 'loading';
}
