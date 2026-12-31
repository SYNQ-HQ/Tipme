'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  GivingPage,
  OrganisationBankUpdateRequest,
  OrganisationBankView,
  OrganisationWithdrawalCodeRequest,
  OrganisationWithdrawalRequest,
  OrganisationWithdrawalRow,
  PayoutBank,
  PayoutBankResolveRequest,
  PayoutBankResolveResponse,
  PayoutDestinationCodeRequest,
  WithdrawalQuoteResponse,
  WithdrawalRequestResult,
} from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';

// TipMe Giving, slice 3a: the owner's bank calls. Owner only: another seat reads 403
// GIVING_SETTLEMENT_NOT_ALLOWED and no seat reads the unknown organisation's 404.

const base = (id: string) =>
  `/v1/giving/organisations/${encodeURIComponent(id)}/settlement`;

/** The bank with its name check and hold, or null before one is added. */
export const loadOrganisationBank = (id: string) =>
  apiFetch<OrganisationBankView | null>(`${base(id)}/bank`);

/** The bank's own name for an account, for the owner to confirm before adding it. */
export const resolveOrganisationBank = (
  id: string,
  body: PayoutBankResolveRequest,
) =>
  apiFetch<PayoutBankResolveResponse>(`${base(id)}/bank/resolve`, {
    method: 'POST',
    body,
  });

/** Emails a code to the acting owner's own address: it names this account, and saves no other. */
export const sendOrganisationBankCode = (
  id: string,
  body: PayoutDestinationCodeRequest,
) =>
  apiFetch<{ sent: true }>(`${base(id)}/bank/code`, { method: 'POST', body });

/** Saves the bank; its name is read again by TipMe, never taken from this body. */
export const saveOrganisationBank = (
  id: string,
  body: OrganisationBankUpdateRequest,
) =>
  apiFetch<OrganisationBankView | null>(`${base(id)}/bank`, {
    method: 'PUT',
    body,
  });

/** The banks a bank can be chosen from (the same list as a person's). */
export const loadPayoutBanks = () => apiFetch<PayoutBank[]>('/v1/payout-banks');

// ---- Slice 3b: Settlement, withdrawals and Paid out ----

/** The Settlement page for an organisation. */
export const settlementHref = (id: string) =>
  `/dashboard/giving/settlement?org=${encodeURIComponent(id)}`;

/** The organisation's totals (owner, HQ admins, Finance), or a branch admin's branch; a Viewer 403s. */
export const settlementPath = (id: string) => base(id);

/** Newest first; `cursor` is the last row's group id. */
export const loadOrganisationWithdrawals = (id: string, cursor?: string) =>
  apiFetch<GivingPage<OrganisationWithdrawalRow>>(
    `${base(id)}/withdrawals${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  );

/** What the organisation can withdraw now, and why not; refused 403 to anyone who may not withdraw. */
export const loadOrganisationQuote = (id: string) =>
  apiFetch<WithdrawalQuoteResponse>(`${base(id)}/quote`);

/** Emails a code to the asker's own address: it names the amount, and approves no other. */
export const sendWithdrawalCode = (
  id: string,
  body: OrganisationWithdrawalCodeRequest,
) =>
  apiFetch<{ sent: true }>(`${base(id)}/withdrawals/code`, {
    method: 'POST',
    body,
  });

/** One key per request, so a double tap never withdraws twice. */
export const requestOrganisationWithdrawal = (
  id: string,
  body: OrganisationWithdrawalRequest,
  idempotencyKey: string,
) =>
  apiFetch<WithdrawalRequestResult>(`${base(id)}/withdrawals`, {
    method: 'POST',
    body,
    headers: { 'idempotency-key': idempotencyKey },
  });

/** Paid to the bank in a period of Lagos days, both included (the Giving view's card). */
export const paidOutPath = (id: string, period: { from: string; to: string }) =>
  `${base(id)}/paid-out?from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}`;

/** Owner only: allow or stop an HQ admin withdrawing. */
export const setAdminMayWithdraw = (
  id: string,
  adminId: string,
  mayWithdraw: boolean,
) =>
  apiFetch<void>(
    `/v1/me/giving/organisations/${encodeURIComponent(id)}/admins/${encodeURIComponent(adminId)}/may-withdraw`,
    { method: 'PUT', body: { mayWithdraw } },
  );

/** What the page has read of the organisation's bank. */
export type BankRead =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; bank: OrganisationBankView | null };

export type BankHandle = {
  read: BankRead;
  /** Reads it again; the answer replaces what is shown. */
  reload: () => Promise<void>;
  /** A save answered with the bank: shown at once. */
  set: (bank: OrganisationBankView | null) => void;
};

/**
 * The owner's bank, read once for the organisation and shared by the checklist and the card, so a
 * save moves both. Only an owner reads it (`enabled`): anyone else's read would be refused.
 */
export function useOrganisationBank(
  organisationId: string,
  enabled: boolean,
): BankHandle {
  const [read, setRead] = useState<{ id: string; state: BankRead } | null>(
    null,
  );
  const settle = useCallback(
    (result: Awaited<ReturnType<typeof loadOrganisationBank>>) =>
      setRead({
        id: organisationId,
        state: result.ok
          ? { kind: 'ready', bank: result.data }
          : { kind: 'failed' },
      }),
    [organisationId],
  );
  const load = useCallback(
    async () => settle(await loadOrganisationBank(organisationId)),
    [organisationId, settle],
  );
  useEffect(() => {
    if (enabled) void loadOrganisationBank(organisationId).then(settle);
  }, [enabled, organisationId, settle]);
  return {
    // Kept with the organisation it belongs to, so switching never shows the last one's bank.
    read: read?.id === organisationId ? read.state : { kind: 'loading' },
    reload: load,
    set: (bank) =>
      setRead({ id: organisationId, state: { kind: 'ready', bank } }),
  };
}
