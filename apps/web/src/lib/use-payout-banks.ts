'use client';
import { useCallback, useEffect, useState } from 'react';
import type { PayoutBank } from '@tipme/contracts';
import {
  loadPayoutBanks,
  payoutBanksStart,
  type PayoutBanksState,
} from './payout-banks.ts';
import { apiFetch } from './session-client.ts';

/**
 * The payment partner's bank list, read once `enabled` and again on `retry`. One hook for every
 * caller (Withdraw, Settings), so the list is read in one place and a failure is never silent.
 */
export function usePayoutBanks(enabled = true): {
  banks: PayoutBank[] | null;
  failed: boolean;
  retry: () => void;
} {
  const [state, setState] = useState<PayoutBanksState>(payoutBanksStart);
  // Bumped by retry: the effect reads again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void loadPayoutBanks((path) => apiFetch<PayoutBank[]>(path)).then(
      (next) => {
        if (current) setState(next);
      },
    );
    return () => {
      current = false;
    };
  }, [enabled, attempt]);
  const retry = useCallback(() => {
    setState(payoutBanksStart);
    setAttempt((n) => n + 1);
  }, []);
  return { banks: state.banks, failed: state.failed, retry };
}
