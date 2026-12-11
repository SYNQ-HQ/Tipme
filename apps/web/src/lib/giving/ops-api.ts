'use client';
import {
  GIFT_REFERENCE_PATTERN,
  type GiftStatus,
  type GivingOrganisationStatus,
  type GivingVerificationState,
  type OpsGiftRow,
  type OpsGivingContact,
  type OpsGivingOrganisationDetail,
  type OpsGivingOrganisationRow,
  type OpsGivingOverview,
  type OpsGivingQueueRow,
  type OpsGivingSettings,
} from '@tipme/contracts';
import { opsAct, opsFetch, opsFetchFile } from '@/lib/ops-staff-api';

// TipMe Giving, Task 16 (spec §6.7): the staff Giving screens' calls and words. Every call goes
// through the admin client, so a fresh code is asked for when the server needs one. Staff words
// only: organisations and givers read GIVING_COPY. "Verified" is the one word both share.

/** Staff words for an organisation's status. Never "approved" (no regulatory claim). */
export const OPS_GIVING_STATUS_WORDS: Record<GivingOrganisationStatus, string> =
  {
    pending: 'Waiting to be verified',
    verified: 'Verified',
    suspended: 'Paused by TipMe',
  };

/** Where an organisation's verification stands, in staff words. */
export const OPS_GIVING_VERIFICATION_WORDS: Record<
  GivingVerificationState,
  string
> = {
  not_started: 'Nothing sent yet',
  draft: 'Started, not sent',
  submitted: 'Sent, waiting for staff',
  more_needed: 'Waiting on the organisation',
  approved: 'Verified',
};

export const OPS_GIFT_STATUS_WORDS: Record<GiftStatus, string> = {
  pending: 'Pending',
  successful: 'Successful',
  failed: 'Failed',
  refunded: 'Refunded',
};

export const OPS_GIFT_METHOD_WORDS = {
  card: 'Card',
  bank_transfer: 'Bank transfer',
} as const;

/** The list filter's choices. */
export const OPS_GIVING_FILTERS: {
  value: '' | GivingOrganisationStatus;
  label: string;
}[] = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Waiting' },
  { value: 'verified', label: 'Verified' },
  { value: 'suspended', label: 'Paused' },
];

/** The Giving area's tabs; each shows only to whoever can read it (the server checks anyway). */
export const OPS_GIVING_TABS: { href: string; label: string; needs: string }[] =
  [
    { href: '/ops/giving', label: 'Organisations', needs: 'search.view' },
    {
      href: '/ops/giving/verifications',
      label: 'Verifications',
      needs: 'search.view',
    },
    { href: '/ops/giving/gifts', label: 'Gift lookup', needs: 'search.view' },
    { href: '/ops/giving/settings', label: 'Settings', needs: 'fees.manage' },
    { href: '/ops/giving/fees', label: 'Fees', needs: 'giving.fees' },
    { href: '/ops/giving/limits', label: 'Limits', needs: 'giving.fees' },
    { href: '/ops/giving/pro-price', label: 'Pro price', needs: 'pro.price' },
  ];

export function listOrganisations(filter: { status?: string; q?: string }) {
  const query = new URLSearchParams();
  if (filter.status) query.set('status', filter.status);
  if (filter.q && filter.q.trim().length >= 2) query.set('q', filter.q.trim());
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return opsFetch<OpsGivingOrganisationRow[]>(
    `/v1/ops/giving/organisations${suffix}`,
  );
}

export const loadOverview = () =>
  opsFetch<OpsGivingOverview>('/v1/ops/giving/overview');

const path = (organisationId: string, action = '') =>
  `/v1/ops/giving/organisations/${encodeURIComponent(organisationId)}${action}`;

export const loadOrganisation = (organisationId: string) =>
  opsFetch<OpsGivingOrganisationDetail>(path(organisationId));

export const revealOrganisationDetails = (
  organisationId: string,
  reason: string,
) =>
  opsFetch<OpsGivingContact>(path(organisationId, '/reveal'), {
    method: 'POST',
    body: { reason },
  });

/** Opens one verification document as a file; audited with the reason, and needs a fresh code. */
export const openOrganisationDocument = (
  organisationId: string,
  documentId: string,
  reason: string,
) =>
  opsFetchFile(
    path(organisationId, `/documents/${encodeURIComponent(documentId)}/open`),
    { method: 'POST', body: { reason } },
  );

/** Verify waits for a second person when one qualifies; suspend and restore apply at once. */
export const changeOrganisation = (
  organisationId: string,
  action: 'verify' | 'suspend' | 'restore',
  reason: string,
) =>
  opsAct<OpsGivingOrganisationDetail>(path(organisationId, `/${action}`), {
    method: 'POST',
    body: { reason },
  });

/** Task 5's queue: oldest sent first, a page at a time; `cursor` is the last row's verification. */
export function loadQueue(state: 'submitted' | 'more_needed', cursor?: string) {
  const query = new URLSearchParams({ state });
  if (cursor) query.set('cursor', cursor);
  return opsFetch<OpsGivingQueueRow[]>(
    `/v1/ops/giving/verifications?${query.toString()}`,
  );
}

/** The queue's two lists: waiting on staff, or sent back and waiting on the organisation. */
export const OPS_GIVING_QUEUE_FILTERS: {
  value: 'submitted' | 'more_needed';
  label: string;
}[] = [
  { value: 'submitted', label: 'Sent, waiting for staff' },
  { value: 'more_needed', label: 'Waiting on the organisation' },
];

/** Task 5's request-more: one person, a reason for the audit and a note the organisation reads. */
export const askForMore = (
  organisationId: string,
  input: { reason: string; note: string },
) =>
  opsFetch<OpsGivingOrganisationDetail>(path(organisationId, '/request-more'), {
    method: 'POST',
    body: input,
  });

export const lookUpGift = (reference: string) =>
  opsFetch<OpsGiftRow | null>(
    `/v1/ops/giving/gifts?reference=${encodeURIComponent(reference.trim())}`,
  );

export const SETTINGS_PATH = '/v1/ops/giving/settings';
export const loadSettings = () => opsFetch<OpsGivingSettings>(SETTINGS_PATH);
export const changeSettings = (body: {
  graceDays: number;
  maxGiftMinor: string | null;
  reason: string;
}) => opsFetch<OpsGivingSettings>(SETTINGS_PATH, { method: 'POST', body });

/** A gift reference as typed: the whole `TMG-XXXX-XXXX`, any case, spaces around ignored. */
export const isGiftReference = (text: string) =>
  GIFT_REFERENCE_PATTERN.test(text.trim().toUpperCase());
