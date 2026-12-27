'use client';
import { useState } from 'react';
import type {
  GivingAuditRow,
  GivingOrganisationDetail,
  GivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { usePanel } from '@/components/dashboard/use-panel';
import { auditPath } from '@/lib/giving/dashboard-api';
import { apiFetch } from '@/lib/session-client';

const A = GIVING_COPY.dashboard.audit;

/** Who made a change: "You", the person's name, or TipMe. */
export const who = (row: GivingAuditRow) =>
  row.you ? A.you : (row.actor ?? A.tipme);

/**
 * The audit log's reads (spec §6.5), shared by today's page and the poster Audit log (the Giving
 * board's G9), moved out of audit-view.tsx unchanged: the first page and the later ones, and a later
 * page that fails.
 */
export function useGivingAudit(
  organisation: GivingOrganisationDetail,
  {
    holds = false,
  }: {
    /** Once someone has read on, the first page moves no more: it would leave a gap before the next. */
    holds?: boolean;
  } = {},
) {
  const path = auditPath(organisation.id);
  const [more, setMore] = useState<{
    rows: GivingAuditRow[];
    next: string | null;
  } | null>(null);
  const [reading, setReading] = useState(false);
  const { data, error, reload } = usePanel<GivingPage<GivingAuditRow>>(path, {
    resync: !holds || (more === null && !reading),
  });
  const rows = data ? [...data.rows, ...(more?.rows ?? [])] : null;
  const next = more ? more.next : (data?.next ?? null);
  // A later page that fails says so; the button stays, to try again.
  const [moreFailed, setMoreFailed] = useState(false);
  const showMore = async () => {
    if (!next) return;
    setMoreFailed(false);
    setReading(true);
    const result = await apiFetch<GivingPage<GivingAuditRow>>(
      auditPath(organisation.id, next),
    );
    setReading(false);
    if (result.ok)
      setMore({
        rows: [...(more?.rows ?? []), ...result.data.rows],
        next: result.data.next,
      });
    else setMoreFailed(true);
  };
  return { data, error, reload, rows, next, moreFailed, reading, showMore };
}
