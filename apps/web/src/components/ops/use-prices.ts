'use client';
import { useCallback, useEffect, useState } from 'react';
import type { OpsProPrice } from '@tipme/contracts';
import { opsFetch } from '@/lib/ops-staff-api';
import { priceRowNotes } from '@/lib/ops-old-price';
import type { SessionResult } from '@/lib/session-client';

// Prices' reads, shared by today's page and the poster Prices (plan 2026-12-14-ops-poster-money).

/** Each price this screen sets: personal Pro always; Business Pro once its route answers. */
export const PLANS = {
  personal: {
    title: 'Personal Pro',
    path: '/v1/ops/pro-price',
    testId: 'pro-price',
    shownOn: 'the Pro page',
  },
  business: {
    title: 'Business Pro',
    path: '/v1/ops/business-pro-price',
    testId: 'business-pro-price',
    shownOn: 'Business → Plan',
  },
} as const;
export type Plan = keyof typeof PLANS;

/**
 * Both histories as one list, newest first, each row with its plan, the price it replaced (only when
 * the price moved) and the old price it shows or took away.
 */
export function mergedHistory(states: OpsProPrice[]) {
  const rows = states.flatMap((state) => state.history);
  const newestFirst = [...rows].sort(
    (a, b) =>
      b.effectiveFrom.localeCompare(a.effectiveFrom) ||
      b.createdAt.localeCompare(a.createdAt),
  );
  return newestFirst.map((row) => {
    const before = newestFirst.find(
      (other) =>
        other.plan === row.plan &&
        other !== row &&
        (other.effectiveFrom < row.effectiveFrom ||
          (other.effectiveFrom === row.effectiveFrom &&
            other.createdAt < row.createdAt)),
    );
    return { row, notes: priceRowNotes(row, before ?? null) };
  });
}

/** Both prices at once; Business Pro's is 404 while the business_pro switch is off. */
const readBoth = () =>
  Promise.all([
    opsFetch<OpsProPrice>(PLANS.personal.path),
    opsFetch<OpsProPrice>(PLANS.business.path),
  ]);

/**
 * Both prices, read on load and again after a change. The Business Pro price is there only when its
 * route answers (404 with the business_pro switch off).
 */
export function usePrices() {
  const [states, setStates] = useState<Partial<Record<Plan, OpsProPrice>>>({});
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const apply = useCallback(
    ([personal, business]: SessionResult<OpsProPrice>[]) => {
      if (!personal?.ok) return setFailed(true);
      setStates({
        personal: personal.data,
        business: business?.ok ? business.data : undefined,
      });
      setLoaded(true);
    },
    [],
  );
  const load = useCallback(async () => apply(await readBoth()), [apply]);

  useEffect(() => {
    void readBoth().then(apply);
  }, [apply]);

  return { states, failed, loaded, load };
}
