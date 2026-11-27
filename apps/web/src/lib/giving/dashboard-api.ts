'use client';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { loadGivingOrganisation, loadGivingRoles } from './setup-api';
import { giftQuery } from './dashboard-period';

// TipMe Giving, Task 11: the dashboard's money views (`GET .../overview|gifts|gifts/:id|gifts.csv|
// audit`). Every call is under `/v1/me/`, credentialed; with the `giving` switch off they all
// answer 404, and the pages then show the site's generic not-found.

const base = (id: string) =>
  `/v1/me/giving/organisations/${encodeURIComponent(id)}`;

export const overviewPath = (
  id: string,
  period: { from: string; to: string },
) => `${base(id)}/overview${giftQuery(period)}`;

export const giftsPath = (id: string, filters: Record<string, string>) =>
  `${base(id)}/gifts${giftQuery(filters)}`;

export const giftsCsvPath = (id: string, filters: Record<string, string>) =>
  `${base(id)}/gifts.csv${giftQuery(filters)}`;

export const giftPath = (id: string, giftId: string) =>
  `${base(id)}/gifts/${encodeURIComponent(giftId)}`;

export const giftReceiptPath = (id: string, giftId: string) =>
  `${giftPath(id, giftId)}/receipt`;

export const auditPath = (id: string, cursor?: string) =>
  `${base(id)}/audit${giftQuery({ cursor })}`;

/** Dashboard addresses, each naming the organisation so a reload keeps it. */
export const givingHref = {
  home: (id: string) => `/dashboard/giving?org=${encodeURIComponent(id)}`,
  transactions: (id: string) =>
    `/dashboard/giving/transactions?org=${encodeURIComponent(id)}`,
  gift: (id: string, giftId: string) =>
    `/dashboard/giving/gifts/${encodeURIComponent(giftId)}?org=${encodeURIComponent(id)}`,
  receipt: (id: string, giftId: string) =>
    `/dashboard/giving/gifts/${encodeURIComponent(giftId)}/receipt?org=${encodeURIComponent(id)}`,
  audit: (id: string) =>
    `/dashboard/giving/audit?org=${encodeURIComponent(id)}`,
};

export type OrganisationRead =
  | { kind: 'loading' }
  /** Giving is off, or this login runs no such organisation: the generic not-found. */
  | { kind: 'off' }
  | { kind: 'failed' }
  | { kind: 'ready'; organisation: GivingOrganisationDetail };

/**
 * The organisation a money page is about: `?org=` when this login helps run it, else its first
 * one. The detail carries the role and plan the page shows its parts by.
 */
export function useGivingOrganisation(): {
  read: OrganisationRead;
  retry: () => Promise<void>;
} {
  const asked = useSearchParams().get('org');
  const [read, setRead] = useState<OrganisationRead>({ kind: 'loading' });
  const load = useCallback(async () => {
    const roles = await loadGivingRoles();
    if (!roles) {
      setRead({ kind: 'off' });
      return;
    }
    const id =
      roles.organisations.find((entry) => entry.id === asked)?.id ??
      roles.organisations[0]?.id;
    if (!id) {
      setRead({ kind: 'off' });
      return;
    }
    const detail = await loadGivingOrganisation(id);
    setRead(
      detail.ok
        ? { kind: 'ready', organisation: detail.data }
        : { kind: detail.status === 404 ? 'off' : 'failed' },
    );
  }, [asked]);
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);
  return { read, retry: load };
}
