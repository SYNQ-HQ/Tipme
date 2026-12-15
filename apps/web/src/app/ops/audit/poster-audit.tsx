'use client';
import { useState, type ReactNode } from 'react';
import type { OpsAuditEntry } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Tape } from '@/components/dashboard-poster';
import {
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { ReadFailureNotice } from '@/components/ops/read-failure-notice';
import { when } from '@/lib/ops-client';
import { auditRow, auditTape } from '@/lib/ops-poster';
import { AuditAction, AuditReason, useAuditLog } from './audit-parts';

// The admin Audit log in the poster style (plan 2026-12-14-ops-poster-record; reference/admin.html
// SCREENS.audit). Presentation only: the read, its fresh code and Show older are today's
// (audit-parts.tsx). The reference's filter row is left out: the log's read has no filters.

export function PosterAudit() {
  const { rows, more, failed, load, loadMore } = useAuditLog();
  const [opened, setOpened] = useState<OpsAuditEntry | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  return (
    <div className="dp ops-now ops-platform-poster ops-record-poster">
      <PosterHead
        title="Audit log"
        chip="Audit log"
        hi="Who did what, when and why."
        big={<div className="ops-word dp-rl">Kept.</div>}
        // True: audit_events' triggers refuse UPDATE and DELETE for everyone (ADR-0010).
        say={{
          text: 'Entries cannot be changed or removed. Not by owners either.',
          highlight: 'cannot be changed or removed',
        }}
        sticker={{ kind: 'heart', tilt: -12 }}
      />
      {rows && (
        <Tape
          items={auditTape(rows ?? []).map((item) => ({
            id: item.id,
            content: (
              <>
                <b>{item.did}</b> {item.what}
              </>
            ),
          }))}
          tone="black"
          angle={-2.2}
        />
      )}
      {/* As today: a failed Show older keeps the rows and pager under the notice; its retry is
          today's (the newest page again). */}
      {failed && (
        <div className="ops-dps-page ops-today">
          <ReadFailureNotice
            failure={failed}
            title="Couldn’t load the audit log"
            onRetry={() => void load()}
          />
        </div>
      )}
      {!rows && !failed && (
        <p className="ops-mute" role="status">
          Loading the audit log
        </p>
      )}
      {rows && (
        <OpsCard title="Newest first">
          {rows.length === 0 ? (
            <p className="ops-mute">
              Nothing recorded yet. Actions appear here as staff work.
            </p>
          ) : (
            <OpsTable
              label="Audit entries, newest first"
              head={['Did', 'What', 'Who', 'When', 'Why']}
              rows={rows.map((row) => {
                const cells = auditRow(row);
                return {
                  key: String(row.seq),
                  cells: [
                    <AuditAction key="a" row={row} />,
                    cells.what,
                    cells.who,
                    when(row.createdAt),
                    <span key="r" className="ops-wrap">
                      <AuditReason row={row} />
                    </span>,
                  ],
                  onOpen: () => setOpened(row),
                  openLabel: `${row.action}, ${when(row.createdAt)}. Open`,
                };
              })}
            />
          )}
        </OpsCard>
      )}
      {rows && more && (
        <div className="ops-pager">
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            disabled={loadingMore}
            aria-busy={loadingMore}
            onClick={() => {
              setLoadingMore(true);
              void loadMore().finally(() => setLoadingMore(false));
            }}
          >
            Show older entries
          </button>
        </div>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened?.action ?? 'Entry'}
        testId="audit-sheet"
      >
        {opened && (
          <div className="ops-dps-page">
            <Fact label="Did">
              <AuditAction row={opened} />
            </Fact>
            <Fact label="What">{auditRow(opened).what}</Fact>
            <Fact label="Who">{auditRow(opened).who}</Fact>
            <Fact label="When">{when(opened.createdAt)}</Fact>
            <Fact label="Why">
              <AuditReason row={opened} />
            </Fact>
          </div>
        )}
      </PosterSheet>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        <small>{children}</small>
      </div>
    </div>
  );
}
