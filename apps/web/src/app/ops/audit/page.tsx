'use client';
import { Button, EmptyWell, Skeleton } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { ReadFailureNotice } from '@/components/ops/read-failure-notice';
import { when } from '@/lib/ops-client';
import { AuditAction, AuditReason, useAuditLog } from './audit-parts';
import { PosterAudit } from './poster-audit';

/** Every staff view, reveal and action, newest first. The log cannot be edited. */
export default function AuditPage() {
  // The dashboard_poster switch on: the poster Audit log (plan 2026-12-14-ops-poster-record), with
  // the same read, fresh code and Show older.
  if (useOpsPosterOn()) return <PosterAudit />;
  return <TodaysAudit />;
}

function TodaysAudit() {
  const { rows, more, failed, load, loadMore } = useAuditLog();

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Audit log</h1>
      <p className="tm-hint">
        Who did what, when and why. Entries cannot be changed or removed.
      </p>
      {failed && (
        <ReadFailureNotice
          failure={failed}
          title="Couldn’t load the audit log"
          onRetry={() => void load()}
        />
      )}
      {!rows && !failed && <Skeleton label="Loading the audit log" />}
      {rows?.length === 0 && (
        <EmptyWell title="Nothing recorded yet">
          <p>Actions appear here as staff work.</p>
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <div
          className="ops-table-wrap"
          role="region"
          aria-label="Audit entries"
          tabIndex={0}
        >
          <table className="ops-table ops-table--stack">
            <caption className="sr-only">Audit entries, newest first</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">Action</th>
                <th scope="col">Subject</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.seq}>
                  <td data-label="When">{when(row.createdAt)}</td>
                  <td data-label="Who">
                    {row.staffUserId
                      ? `Staff …${row.staffUserId.slice(-6)}`
                      : 'System'}
                  </td>
                  <td data-label="Action">
                    <AuditAction row={row} />
                  </td>
                  <td data-label="Subject">
                    {row.subjectType
                      ? `${row.subjectType} …${(row.subjectId ?? '').slice(-6)}`
                      : '—'}
                  </td>
                  <td data-label="Reason">
                    <AuditReason row={row} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && (
        <Button variant="secondary" onClick={() => void loadMore()}>
          Show older entries
        </Button>
      )}
    </section>
  );
}
