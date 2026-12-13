'use client';
import { useEffect, useState } from 'react';
import type {
  CollectStatusView,
  OwnPayoutDestinationState,
} from '@tipme/contracts';
import { holderName } from '@/lib/bank-holder-name';
import { apiFetch } from '@/lib/session-client';

/**
 * The account holder's name for the poster Withdraw bank row: the owner's own read, nothing more.
 * A You collect recipient's is in the collect read already; a direct recipient's is read once from
 * `GET /v1/me/payout-destination` (the quote carries no name). Null until read, when none is
 * stored, or when the read fails: the row then stays as it is. Never sent anywhere else.
 */
export function useBankHolder(
  collect: CollectStatusView | null,
): string | null {
  const [direct, setDirect] = useState<string | null>(null);
  const isDirect = collect === null;
  useEffect(() => {
    if (!isDirect) return;
    let live = true;
    void apiFetch<OwnPayoutDestinationState>('/v1/me/payout-destination').then(
      (result) => {
        if (live && result.ok)
          setDirect(holderName(result.data.destination?.accountName));
      },
    );
    return () => {
      live = false;
    };
  }, [isDirect]);
  return isDirect ? direct : holderName(collect.bank?.accountName);
}
