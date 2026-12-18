'use client';
import Link from 'next/link';
import { useId, useState } from 'react';
import { Badge, Button, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { age, ISSUE_KIND_LABELS, SEVERITY_LABELS } from '@/lib/ops-client';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterIssues } from './poster-issues';
import {
  useIssuesList,
  type IssueFilters,
} from '@/components/ops/use-issues-list';

/**
 * Everything that needs a person, newest first. With live updates, the first page reads again on
 * `ops.issues.changed`; without them (or while the stream is off), every 30 seconds while open.
 */
export default function IssuesPage() {
  // The dashboard_poster switch on: the poster inbox (plan 2026-12-14-ops-poster-now), with the
  // same reads, filters and refresh.
  if (useOpsPosterOn()) return <PosterIssues />;
  return <TodaysIssues />;
}

function TodaysIssues() {
  const id = useId();
  const [filters, setFilters] = useState<IssueFilters>({
    status: 'open',
    severity: '',
  });
  const { list, now, status, ownTimer, firstPage, loadMore } =
    useIssuesList(filters);
  const { issues, more, newChanges, failed } = list;

  return (
    <section
      className="dashboard-section ops-page-body"
      aria-labelledby={`${id}-title`}
    >
      <h1 id={`${id}-title`}>Issues</h1>
      <div className="ops-filters">
        <div className="tm-field">
          <label htmlFor={`${id}-status`}>Status</label>
          <select
            id={`${id}-status`}
            className="tm-input"
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          >
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="">All</option>
          </select>
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-severity`}>Kind of problem</label>
          <select
            id={`${id}-severity`}
            className="tm-input"
            value={filters.severity}
            onChange={(e) =>
              setFilters({ ...filters, severity: e.target.value })
            }
          >
            <option value="">All</option>
            <option value="money">Money</option>
            <option value="account">Account</option>
            <option value="info">Info</option>
          </select>
        </div>
      </div>
      {failed && (
        <Slip dense tone="error" title="Couldn’t load the issues">
          {ownTimer || status === 'polling'
            ? 'Check your connection; the list retries every 30 seconds.'
            : 'Check your connection; the list tries again when something changes.'}
        </Slip>
      )}
      {newChanges && (
        <p>
          <Button variant="quiet" onClick={() => void firstPage('replace')}>
            New changes: show
          </Button>
        </p>
      )}
      {!issues && !failed && <Skeleton label="Loading issues" />}
      {issues?.length === 0 && (
        <EmptyWell title="Nothing needs you">
          <p>No issues match these filters.</p>
        </EmptyWell>
      )}
      {issues && issues.length > 0 && (
        <ul className="ops-list">
          {issues.map((issue) => (
            <li key={issue.id}>
              {/* No prefetch: up to 50 rows in view each prefetched /ops/issues/<id>, and the
                  burst held the inbox's own reads back. A row opens one issue at a time. */}
              <Link
                href={`/ops/issues/${issue.id}`}
                className="ops-row"
                prefetch={false}
              >
                <span className="ops-row__head">
                  <Badge
                    className={`ops-severity ops-severity--${issue.severity}`}
                  >
                    {SEVERITY_LABELS[issue.severity]}
                  </Badge>
                  <strong>{ISSUE_KIND_LABELS[issue.kind] ?? issue.kind}</strong>
                  {/* Priority support: a Pro member's request, sorted first. */}
                  {issue.priority && (
                    <Badge className="ops-priority">Pro · answer first</Badge>
                  )}
                  <span className="tm-hint">
                    {issue.status === 'resolved' ? 'Resolved · ' : ''}
                    {age(issue.openedAt, now)}
                  </span>
                </span>
                <span>{issue.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <Button variant="secondary" onClick={() => void loadMore()}>
          Show more
        </Button>
      )}
    </section>
  );
}
