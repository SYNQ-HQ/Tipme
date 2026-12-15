'use client';
import { useCallback, useEffect, useState } from 'react';
import type { OpsMetricsEnvelope, OpsVisibility } from '@tipme/contracts';
import { opsFetch } from '@/lib/ops-staff-api';

/**
 * Visibility's read (lifted unchanged out of page.tsx for the poster Visibility, plan
 * 2026-12-14-ops-poster-platform): the 28-day metrics, read on load and on a retry.
 */
export function useVisibility() {
  const [data, setData] = useState<OpsMetricsEnvelope<OpsVisibility> | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const read = useCallback(
    () =>
      opsFetch<OpsMetricsEnvelope<OpsVisibility>>(
        '/v1/ops/metrics/visibility',
      ).then((result) => {
        if (!result.ok) return setFailed(true);
        setFailed(false);
        setData(result.data);
      }),
    [],
  );
  useEffect(() => {
    void read();
  }, [read]);
  return { data, failed, read };
}
