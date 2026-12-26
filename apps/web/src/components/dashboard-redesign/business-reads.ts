'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  BusinessBalance,
  BusinessDetail,
  InvitationRow,
} from '@tipme/contracts';
import { loadBusinessCodes, type CodesAnswer } from '@/lib/business/codes-api';
import { loadInvitations } from '@/lib/business/members-api';
import {
  useBusinessLive,
  useBusinessRevision,
} from '@/lib/business/use-business-live';
import { apiFetch } from '@/lib/session-client';

// Small reads the redesigned Business needs beside the shared ones (use-business-poster.ts).

/**
 * The open invitations; undefined while they load, null when they didn't. `cancelled`: the owners' ones
 * the release that brought in codes cancelled, until each is sent again.
 */
export function useInvitations(businessId: string) {
  const [rows, setRows] = useState<InvitationRow[] | null | undefined>();
  const reload = useCallback(() => {
    void loadInvitations(businessId).then((result) =>
      // A failed re-read keeps what is shown.
      setRows((shown) => (result.ok ? result.data : (shown ?? null))),
    );
  }, [businessId]);
  useEffect(reload, [reload]);
  useBusinessLive(reload);
  return {
    rows: rows?.filter((row) => row.state === 'open') ?? rows,
    cancelled: rows?.filter((row) => row.needsCode) ?? [],
    reload,
  };
}
export type Invitations = ReturnType<typeof useInvitations>;

/**
 * An owner's balance for the list's one line; null until read, and while sharing tips is off. Only
 * TipMe's own record: the Money part asks our payment partner what can go.
 */
export function useBalance(
  businessId: string,
  owner: boolean,
): BusinessBalance | null {
  const [balance, setBalance] = useState<BusinessBalance | null>(null);
  const revision = useBusinessRevision();
  useEffect(() => {
    if (!owner) return;
    void apiFetch<BusinessBalance>(
      `/v1/me/businesses/${businessId}/balance`,
    ).then((result) => {
      if (result.ok) setBalance(result.data);
    });
  }, [businessId, owner, revision]);
  return balance;
}

/** Every code the business may print; null while it loads, and before TipMe verifies it. */
export function useCodes(business: BusinessDetail) {
  const [answer, setAnswer] = useState<CodesAnswer | null>(null);
  const [asked, setAsked] = useState(0);
  const verified = business.status === 'verified';
  const revision = useBusinessRevision();
  useEffect(() => {
    if (!verified) return;
    let live = true;
    void loadBusinessCodes(business.id).then((next) => {
      if (live)
        setAnswer((shown) =>
          next.state === 'failed' && shown?.state === 'ready' ? shown : next,
        );
    });
    return () => {
      live = false;
    };
  }, [business.id, verified, asked, revision]);
  return {
    answer: verified ? answer : null,
    retry: () => setAsked((n) => n + 1),
  };
}
