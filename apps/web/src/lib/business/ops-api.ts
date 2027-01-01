'use client';
import type {
  BusinessNameRefusal,
  BusinessStatus,
  OpsBusinessContact,
  OpsBusinessDetail,
  OpsBusinessRow,
} from '@tipme/contracts';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

// TipMe for businesses, lane B2: the admin Businesses screens' calls. Every one goes through the
// admin client, so a fresh code is asked for when the server needs one.

/** Staff words for a status. A verified business is never called "approved" (M10). */
export const OPS_BUSINESS_STATUS_WORDS: Record<BusinessStatus, string> = {
  pending: 'Waiting to be verified',
  verified: 'Verified business',
  suspended: 'Paused by TipMe',
};

/** The list filter's choices, in the board's words. */
export const OPS_BUSINESS_FILTERS: {
  value: '' | BusinessStatus;
  label: string;
}[] = [
  { value: 'pending', label: 'Waiting' },
  { value: 'verified', label: 'Verified' },
  { value: 'suspended', label: 'Paused' },
  { value: '', label: 'All' },
];

export function listBusinesses(filter: { status?: string; q?: string }) {
  const query = new URLSearchParams();
  if (filter.status) query.set('status', filter.status);
  if (filter.q && filter.q.trim().length >= 2) query.set('q', filter.q.trim());
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return opsFetch<OpsBusinessRow[]>(`/v1/ops/businesses${suffix}`);
}

const path = (businessId: string, action = '') =>
  `/v1/ops/businesses/${encodeURIComponent(businessId)}${action}`;

export const loadBusiness = (businessId: string) =>
  opsFetch<OpsBusinessDetail>(path(businessId));

export const revealContact = (businessId: string, reason: string) =>
  opsFetch<OpsBusinessContact>(path(businessId, '/reveal'), {
    method: 'POST',
    body: { reason },
  });

/** Verify waits for a second person when one qualifies; suspend and restore apply at once. */
export const changeBusiness = (
  businessId: string,
  action: 'verify' | 'suspend' | 'restore',
  reason: string,
) =>
  opsAct<OpsBusinessDetail>(path(businessId, `/${action}`), {
    method: 'POST',
    body: { reason },
  });

/**
 * Owner-change lock (14 Nov 2026): TipMe removes a business owner as a serious action. It waits
 * for a second person when one qualifies, and never removes the last owner.
 */
export const removeBusinessOwner = (
  businessId: string,
  managerId: string,
  reason: string,
) =>
  opsAct<OpsBusinessDetail>(
    path(businessId, `/owners/${encodeURIComponent(managerId)}/remove`),
    { method: 'POST', body: { reason } },
  );

/**
 * The new name its owner asked for (ADR-0030). Approving waits for a second person when one
 * qualifies; refusing, with one of our reasons for the owners, applies at once.
 */
export const decideBusinessName = (
  businessId: string,
  changeId: string,
  decision:
    { approve: true } | { approve: false; refusal: BusinessNameRefusal },
  reason: string,
) =>
  opsAct<OpsBusinessDetail>(
    path(
      businessId,
      `/name-changes/${encodeURIComponent(changeId)}/${decision.approve ? 'approve' : 'refuse'}`,
    ),
    {
      method: 'POST',
      body: {
        reason,
        ...(!decision.approve && { refusal: decision.refusal }),
      },
    },
  );

/**
 * One business's daily withdrawal limit (28 Dec 2026): a higher one in kobo, or null for everyone's.
 * It waits for a second person when one qualifies.
 */
export const setBusinessDailyLimit = (
  businessId: string,
  dailyLimitMinor: string | null,
  reason: string,
) =>
  opsAct<OpsBusinessDetail>(path(businessId, '/daily-limit'), {
    method: 'POST',
    body: { reason, dailyLimitMinor },
  });
