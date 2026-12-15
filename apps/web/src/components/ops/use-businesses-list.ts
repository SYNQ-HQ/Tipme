'use client';
import { useEffect, useState } from 'react';
import type { OpsBusinessRow } from '@tipme/contracts';
import { listBusinesses } from '@/lib/business/ops-api';

/**
 * The Businesses list (PR B2), lifted unchanged out of app/ops/businesses/page.tsx so today's page
 * and the poster (plan 2026-12-14-ops-poster-people) share one read: "Waiting" first, a search
 * after a short pause. `round` reads it again (the poster, after a change in a sheet).
 */
export function useBusinessesList(round = 0) {
  const [status, setStatus] = useState<string>('pending');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<OpsBusinessRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        void listBusinesses({ status, q: search }).then((result) => {
          if (!current) return;
          setFailed(!result.ok);
          setRows(result.ok ? result.data : null);
        }),
      search ? 250 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [status, search, round]);

  return { status, setStatus, search, setSearch, rows, failed };
}
