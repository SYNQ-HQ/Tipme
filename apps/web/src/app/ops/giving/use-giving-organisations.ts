'use client';
import { useEffect, useState } from 'react';
import type {
  OpsGivingOrganisationRow,
  OpsGivingOverview,
} from '@tipme/contracts';
import { listOrganisations, loadOverview } from '@/lib/giving/ops-api';

/**
 * Giving's counts and its organisations (Task 16, spec §6.7), lifted unchanged out of today's page
 * so it and the poster (plan 2026-12-14-ops-poster-giving) share one read: every status first, a
 * search after a short pause. The counts are left out when they can't be read, as today.
 */
export function useGivingOrganisations() {
  const [overview, setOverview] = useState<OpsGivingOverview | null>(null);
  const [status, setStatus] = useState<string>('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<OpsGivingOrganisationRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void loadOverview().then((result) => {
      if (current && result.ok) setOverview(result.data);
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        void listOrganisations({ status, q: search }).then((result) => {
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
  }, [status, search]);

  return { overview, status, setStatus, search, setSearch, rows, failed };
}
