'use client';
import { useEffect, useState } from 'react';
import type { OpsHealth } from '@tipme/contracts';
import { opsFetch } from '@/lib/ops-staff-api';

/**
 * Live pages now (plan 2026-12-14-ops-poster-people): the Overview's own health read, for those who
 * may read it (analytics.view); null until read, or for anyone else.
 */
export function useLivePages(enabled: boolean): number | null {
  const [live, setLive] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void opsFetch<OpsHealth>('/v1/ops/metrics/health').then((result) => {
      if (current && result.ok) setLive(result.data.recipients.livePages);
    });
    return () => {
      current = false;
    };
  }, [enabled]);
  return live;
}
