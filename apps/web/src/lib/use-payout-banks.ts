'use client';
import { useCallback, useEffect, useReducer, useState } from 'react';
import {
  payoutBanksReducer,
  payoutBanksStart,
  readPayoutBanks,
  type PayoutBanksState,
} from './payout-banks.ts';
import { apiFetch } from './session-client.ts';

const defaultRead: Parameters<typeof readPayoutBanks>[0] = (path) =>
  apiFetch(path);

/**
 * The payment partner's bank list, read once `enabled` and again on `retry`. One hook for every
 * caller (Withdraw, Settings), so the list is read in one place and a failure is never silent.
 * Returns the state the form draws from (`bankListSlot`) and `retry`.
 */
export function usePayoutBanks(
  enabled = true,
  read = defaultRead,
): { state: PayoutBanksState; retry: () => void } {
  const [state, dispatch] = useReducer(payoutBanksReducer, payoutBanksStart);
  // Bumped by retry: the effect reads again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void readPayoutBanks(read).then((answer) => {
      if (current) dispatch({ type: 'answered', answer });
    });
    return () => {
      current = false;
    };
  }, [enabled, attempt, read]);
  const retry = useCallback(() => {
    dispatch({ type: 'retry' });
    setAttempt((n) => n + 1);
  }, []);
  return { state, retry };
}
