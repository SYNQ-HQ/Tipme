import { useEffect, useState } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { longDateOf } from '@/lib/lagos-time';
import { freeNotice } from '@/lib/redesign-business';
import { apiFetch } from '@/lib/session-client';
import type { PlanModel } from './use-plan';

/** TipMe has just said yes. Seen once: it stays for this visit, though the business read again no longer says so. */
export function useVerifiedMoment(
  business: BusinessDetail,
  signup: boolean,
): boolean {
  const [celebrate] = useState(signup && business.you.celebrate === true);
  useEffect(() => {
    if (celebrate)
      void apiFetch(`/v1/me/businesses/${business.id}/verified-seen`, {
        method: 'POST',
        body: {},
      });
  }, [celebrate, business.id]);
  return celebrate;
}

/** What Business Pro ending means here, or null. Not the website's "Pay by": the app takes no payment for it. */
export function freeWords(
  business: BusinessDetail,
  /** People on the team; null until read. */
  staff: number | null,
  plan: Pick<PlanModel, 'graceEndsAt'> | null,
) {
  const told = freeNotice({
    free: business.freeLimits,
    staff,
    lapsedAt: business.proLapsedAt ?? null,
    graceEndsAt: plan?.graceEndsAt ?? null,
  });
  if (!told || told.kind !== 'grace' || !plan?.graceEndsAt) return told;
  return {
    ...told,
    body: told.body.replace(
      /^Pay by .*? to keep it\./,
      `You keep it until ${longDateOf(plan.graceEndsAt)}.`,
    ),
  };
}
