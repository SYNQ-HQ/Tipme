'use client';
import { useCallback, useEffect, useState } from 'react';
import type { OpsProPrice } from '@tipme/contracts';
import { opsFetch } from '@/lib/ops-staff-api';

export const GIVING_PRO_WORDS = {
  title: 'Giving Pro',
  path: '/v1/ops/giving-pro-price',
  testId: 'giving-pro-price',
  shownOn: 'Giving → Plan',
} as const;

/**
 * Giving Pro's price read (TipMe Giving, Task 13), lifted unchanged out of today's page so it and
 * the poster (plan 2026-12-14-ops-poster-giving) share it: undefined while loading, null when it
 * couldn't be read.
 */
export function useGivingProPrice() {
  const [state, setState] = useState<OpsProPrice | null | undefined>(undefined);

  const load = useCallback(async () => {
    const answer = await opsFetch<OpsProPrice>(GIVING_PRO_WORDS.path);
    setState(answer.ok ? answer.data : null);
  }, []);

  useEffect(() => {
    void opsFetch<OpsProPrice>(GIVING_PRO_WORDS.path).then((answer) =>
      setState(answer.ok ? answer.data : null),
    );
  }, []);

  return { state, load };
}
