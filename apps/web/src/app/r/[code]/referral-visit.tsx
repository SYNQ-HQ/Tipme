'use client';
import { useEffect } from 'react';
import { getDeviceSignals, referralApi } from '@/lib/referral-client';
import { runReferralVisit } from '@/lib/referral-flow';

/** Tells the server about the visit, then moves on to `next` (already cleaned on the server). */
export function ReferralVisit({ code, next }: { code: string; next: string }) {
  useEffect(() => {
    void runReferralVisit({
      code,
      next,
      api: referralApi,
      collect: getDeviceSignals,
      replace: (to) => location.replace(to),
    });
  }, [code, next]);
  return null;
}
