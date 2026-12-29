'use client';
import { useEffect, useRef } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingAudit } from '@/app/dashboard/giving/audit/use-giving-audit';
import { useOnline } from '@/components/use-online';
import { LOG_WORDS, logDays, logLine } from '@/lib/redesign-giving-running';
import { Bone, LoadFailedCard } from './parts';
import { useLagosToday } from './use-lagos-today';

/** Who did what, by day (batch 10, approved 27 Dec 2026). The reads and later pages are today's. */
export function GivingLog({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const today = useLagosToday();
  const online = useOnline();
  const { error, reload, rows, next, moreFailed, showMore, reading } =
    useGivingAudit(organisation, { holds: true });
  const list = useRef<HTMLElement>(null);
  /** How many were shown when "Show more" was pressed. */
  const before = useRef<number | null>(null);
  const count = rows?.length;
  useEffect(() => {
    if (before.current === null || !count || count === before.current) return;
    // "Show more" goes with the last page: the keyboard goes on from its first change.
    if (!next)
      list.current
        ?.querySelectorAll<HTMLElement>('.dr-row')
        [before.current]?.focus();
    before.current = null;
  }, [count, next]);

  if (!rows)
    return error ? (
      <LoadFailedCard onRetry={reload} />
    ) : (
      <section className="dr-card dr-bones" role="status">
        <span className="sr-only">Loading what changed</span>
        <Bone height={24} width="30%" />
        {[1, 2, 3].map((n) => (
          <Bone key={n} height={48} />
        ))}
      </section>
    );
  if (rows.length === 0)
    return (
      <section className="dr-card dr-glog">
        <p className="dr-lead">Nothing has changed yet</p>
        <p className="dr-quiet">Each change shows here with who made it.</p>
      </section>
    );
  return (
    <div className="dr-glog">
      <p className="sr-only" role="status">
        {rows.length} {rows.length === 1 ? 'change' : 'changes'}
        {next ? ', and more' : ''}
      </p>
      <section ref={list} className="dr-card">
        {logDays(rows, today).map(({ title, rows: changes }) => (
          <section key={title} className="dr-group">
            <div className="dr-group__top">
              <h2>{title}</h2>
            </div>
            {changes.map((row) => (
              <div key={row.id} className="dr-row dr-row--told" tabIndex={-1}>
                <span className="dr-row__words">
                  <b>{LOG_WORDS[row.action]}</b>
                  <small>{logLine(row)}</small>
                </span>
              </div>
            ))}
          </section>
        ))}
      </section>
      {next && (
        <>
          {moreFailed && (
            <p className="dr-glog__rest" role="alert">
              The rest didn’t load.
            </p>
          )}
          <button
            type="button"
            className="dr-btn dr-btn--ground"
            disabled={!online}
            aria-busy={reading}
            onClick={() => {
              if (reading) return;
              before.current = rows.length;
              void showMore();
            }}
          >
            {moreFailed ? 'Try again' : 'Show more'}
          </button>
        </>
      )}
    </div>
  );
}
