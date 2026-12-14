'use client';
// The Audit log's logic, lifted unchanged out of page.tsx so today's page and the poster Audit log
// (plan 2026-12-14-ops-poster-record) share one path: the read, its fresh code and Show older.
import { useCallback, useEffect, useState } from 'react';
import type { OpsAuditEntry } from '@tipme/contracts';
import { readFailure, type ReadFailure } from '@/lib/ops-answers';
import { auditActionWords, auditWords } from '@/lib/ops-audit-words';
import { opsFetch } from '@/lib/ops-staff-api';

export function useAuditLog() {
  const [rows, setRows] = useState<OpsAuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState<ReadFailure | null>(null);

  // opsFetch asks for a fresh code when the server wants one, then reads again. Only if that is
  // turned down (or the role truly lacks the log) does this say why it didn't load.
  const load = useCallback(async () => {
    const result = await opsFetch<OpsAuditEntry[]>('/v1/ops/audit');
    if (!result.ok) return setFailed(readFailure(result, 'the audit log'));
    setFailed(null);
    setRows(result.data);
    setMore(result.data.length === 50);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    void load();
  }, [load]);

  const loadMore = async () => {
    const last = rows?.at(-1);
    if (!last) return;
    const result = await opsFetch<OpsAuditEntry[]>(
      `/v1/ops/audit?cursor=${last.seq}`,
    );
    if (!result.ok) return setFailed(readFailure(result, 'the audit log'));
    setFailed(null);
    setRows([...(rows ?? []), ...result.data]);
    setMore(result.data.length === 50);
  };

  return { rows, more, failed, load, loadMore };
}

/** The action's name, and under it its words where it has some (referral links). */
export function AuditAction({ row }: { row: OpsAuditEntry }) {
  const words = auditActionWords(row);
  return (
    <span>
      <span className="ops-mono">{row.action}</span>
      {words && <span className="ops-audit__detail">{words}</span>}
    </span>
  );
}

/** The written reason, then what changed in plain words (never the stored JSON). */
export function AuditReason({ row }: { row: OpsAuditEntry }) {
  const { reason, detail } = auditWords(row);
  if (!reason && !detail) return <>—</>;
  // One wrapper, so on a phone (where the cell is a label | value grid) both lines sit in the value.
  return (
    <span>
      {reason ?? '—'}
      {detail && <span className="ops-audit__detail">{detail}</span>}
    </span>
  );
}
