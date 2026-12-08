'use client';
import { useEffect } from 'react';
import { getDeviceSignals, referralApi } from '@/lib/referral-client';
import { runReferralVisit } from '@/lib/referral-flow';

/**
 * Tells the server about the visit, then moves on to `next` (already cleaned on the server), or
 * through the API link `through` when the visit could not be confirmed.
 */
export function ReferralVisit({
  code,
  next,
  through,
}: {
  code: string;
  next: string;
  through: string;
}) {
  useEffect(() => {
    void runReferralVisit({
      code,
      next,
      through,
      api: referralApi,
      collect: getDeviceSignals,
      replace: (to) => location.replace(to),
    });
  }, [code, next, through]);
  return null;
}
