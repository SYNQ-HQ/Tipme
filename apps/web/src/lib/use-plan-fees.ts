'use client';
import { useEffect, useState } from 'react';
import { planFees } from './api-client';
import { planFeePercentsOf } from './fee-share';
import type { PlanFeeRead } from './plan-fee-line';

/**
 * TipMe's live fee per plan in the browser (owner, 18 Nov 2026). It never guesses (UI-01): it is
 * `reading` until the server answers, then `read` with the server's rates, or `failed`. The coded
 * defaults are not used here, because staff may have changed the rates since.
 */
export function usePlanFees(): PlanFeeRead {
  const [read, setRead] = useState<PlanFeeRead>({ state: 'reading' });
  useEffect(() => {
    let live = true;
    void planFees().then((result) => {
      const fees = result.ok ? planFeePercentsOf(result.data) : null;
      if (live) setRead(fees ? { state: 'read', fees } : { state: 'failed' });
    });
    return () => {
      live = false;
    };
  }, []);
  return read;
}
