import type { GivingOrganisationDetail } from '@tipme/contracts';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
import { getReadySteps } from '@/lib/giving/get-ready';

/**
 * The owner's Get ready checklist (spec 2026-12-10, slice 3a), shared by today's checklist and the
 * poster's (the Giving board's G11), moved out of get-ready.tsx unchanged: the steps (null for
 * anyone but the owner, once the bank is checked, or while suspended) and whether TipMe is checking
 * the bank's name. A verified owner's checklist is the bank's: it waits for the bank to be read.
 */
export function getReadyState(
  organisation: GivingOrganisationDetail,
  bank: BankHandle,
) {
  const read = bank.read.kind === 'ready' ? bank.read.bank : undefined;
  return {
    steps: getReadySteps({ ...organisation, bank: read }),
    bankChecking: read?.nameCheck === 'review',
  };
}
