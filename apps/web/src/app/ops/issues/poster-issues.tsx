'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveEventType, OpsIssue } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import {
  issuesQuery,
  useIssuesList,
  type IssueFilters,
} from '@/components/ops/use-issues-list';
import type { LiveRead } from '@/lib/live-refetch';
import { age, ISSUE_KIND_LABELS, SEVERITY_LABELS } from '@/lib/ops-client';
import { useLiveEvents } from '@/components/live/live-provider';
import {
  createLatestReads,
  issueCounts,
  issueKindToggle,
  issuesCardTitle,
  issuesHead,
  type IssueSeverity,
} from '@/lib/ops-poster';
import { opsFetch } from '@/lib/ops-staff-api';
import { IssueDetail } from './issue-detail';

// The admin Issues inbox in the poster style (plan 2026-12-14-ops-poster-now; reference/admin.html
// SCREENS.issues, oik, oissue, oresolve). Presentation only: the list, its filters, "Show more",
// live signals and refresh are today's (use-issues-list.ts), and a row opens the issue's own page
// content (issue-detail.tsx) in a sheet, with every action and reveal it has today.

/** The inbox reads 50 issues a page (the API's limit): one more page means "50+". */
const PAGE = 50;
const KINDS: IssueSeverity[] = ['money', 'account', 'info'];
const ISSUES_CHANGED: readonly LiveEventType[] = ['ops.issues.changed'];
const NO_SIGNALS: readonly LiveEventType[] = [];
const STATUSES: { value: string; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: '', label: 'All' },
];
const TAGS: Record<string, string> = {
  money: 'ops-tag ops-bad',
  account: 'ops-tag ops-p',
  info: 'ops-tag ops-plain',
};

export function PosterIssues() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const [filters, setFilters] = useState<IssueFilters>({
    status: 'open',
    severity: '',
  });
  // The open issues of each kind (first page each), for the giant count, the stamps and the tape.
  const [open, setOpen] = useState<Record<IssueSeverity, OpsIssue[] | null>>({
    money: null,
    account: null,
    info: null,
  });
  // Read on first load, on the issues signal and resync, and after an outcome: not on each filter
  // change or 30 s tick. Only the newest answer lands (an older one arriving late is dropped).
  const [countReads] = useState(createLatestReads);
  const readOpen = useCallback(
    async (live?: LiveRead) => {
      const ticket = countReads.start();
      await Promise.all(
        KINDS.map((severity) =>
          opsFetch<OpsIssue[]>(issuesQuery({ status: 'open', severity }), live),
        ),
      ).then(([money, account, info]) => {
        if (!countReads.land(ticket)) return;
        setOpen({
          money: money!.ok ? money!.data : null,
          account: account!.ok ? account!.data : null,
          info: info!.ok ? info!.data : null,
        });
      });
    },
    [countReads],
  );
  useEffect(() => {
    void readOpen();
  }, [readOpen]);
  useLiveEvents(ISSUES_CHANGED, (live) => readOpen(live), { resync: false });
  useLiveEvents(NO_SIGNALS, (live) => readOpen(live));
  const { list, now, status, ownTimer, firstPage, loadMore } =
    useIssuesList(filters);
  const { issues, more, newChanges, failed } = list;
  const [opened, setOpened] = useState<OpsIssue | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const counts = issueCounts(
    {
      money: open.money?.length ?? null,
      account: open.account?.length ?? null,
      info: open.info?.length ?? null,
    },
    PAGE,
  );
  const newest = KINDS.flatMap((kind) => open[kind] ?? [])
    .sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt))
    .slice(0, 6);

  return (
    <div ref={root} className="dp ops-now ops-issues-poster">
      <PosterHead
        title="Issues"
        chip="Issues inbox"
        hi="Open right now:"
        big={<GiantCount value={counts.total ?? '—'} label="Open right now:" />}
        say={issuesHead(counts)}
        sticker={{ kind: 'heart', tilt: 12 }}
      >
        <div
          className="ops-hstamps dp-rv"
          role="group"
          aria-label="Kind of problem"
        >
          {KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className="dp-stamp ops-kstamp"
              aria-pressed={filters.severity === kind}
              onClick={() =>
                setFilters({
                  ...filters,
                  severity: issueKindToggle(filters.severity, kind),
                })
              }
            >
              <span>{SEVERITY_LABELS[kind]}</span>
              <b className="dp-num">{counts[kind] ?? '—'}</b>
              <small>tap to filter</small>
            </button>
          ))}
        </div>
      </PosterHead>
      {stamp}
      <Tape
        items={newest.map((issue) => ({
          id: issue.id,
          content: (
            <>
              <b>{SEVERITY_LABELS[issue.severity]}</b>{' '}
              {ISSUE_KIND_LABELS[issue.kind] ?? issue.kind}
            </>
          ),
        }))}
        tone="black"
        angle={-2.2}
      />
      {outcome && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      <div className="ops-fil dp-rv">
        <div className="ops-seg" role="group" aria-label="Status">
          {STATUSES.map((option) => (
            <button
              key={option.label}
              type="button"
              aria-pressed={filters.status === option.value}
              onClick={() => setFilters({ ...filters, status: option.value })}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load the issues">
            {ownTimer || status === 'polling'
              ? 'Check your connection; the list retries every 30 seconds.'
              : 'Check your connection; the list tries again when something changes.'}
          </Banner>
        </div>
      )}
      <OpsCard
        title={issuesCardTitle(filters.status, filters.severity)}
        right={
          issues ? (
            <span className="ops-mute">
              {issues.length}
              {more ? '+' : ''} showing
            </span>
          ) : undefined
        }
      >
        {newChanges && (
          <p>
            <button
              type="button"
              className="ops-link"
              onClick={() => void firstPage('replace')}
            >
              New changes: show
            </button>
          </p>
        )}
        {!issues && !failed && (
          <p className="ops-mute" role="status">
            Loading issues
          </p>
        )}
        {issues?.length === 0 && (
          <p className="ops-mute">
            Nothing needs you. No issues match these filters.
          </p>
        )}
        {issues && issues.length > 0 && (
          <OpsTable
            label="Issues"
            head={['Kind', 'Problem', 'Detail', 'Age']}
            rows={issues.map((issue) => ({
              key: issue.id,
              cells: [
                <span key="k" className={TAGS[issue.severity]}>
                  {SEVERITY_LABELS[issue.severity]}
                </span>,
                <>
                  {ISSUE_KIND_LABELS[issue.kind] ?? issue.kind}
                  {/* Priority support: a Pro member's request, sorted first. */}
                  {issue.priority && (
                    <span className="ops-tag ops-p ops-tag-after">
                      Pro · answer first
                    </span>
                  )}
                </>,
                <span key="s" className="ops-wrap">
                  {issue.summary}
                </span>,
                <>
                  {issue.status === 'resolved' ? 'Resolved · ' : ''}
                  {age(issue.openedAt, now)}
                </>,
              ],
              onOpen: () => {
                setOutcome(null);
                setOpened(issue);
              },
              openLabel: `${SEVERITY_LABELS[issue.severity]}: ${
                ISSUE_KIND_LABELS[issue.kind] ?? issue.kind
              }. Open`,
            }))}
          />
        )}
        {more && (
          <div className="ops-more">
            <button
              type="button"
              className="dp-pill dp-pill-black"
              onClick={() => void loadMore()}
            >
              Show more
            </button>
          </div>
        )}
      </OpsCard>
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={
          opened ? (ISSUE_KIND_LABELS[opened.kind] ?? opened.kind) : 'The issue'
        }
        testId="issue-sheet"
      >
        {opened && (
          <div className="ops-dps-page ops-page ops-issue-sheet">
            <IssueDetail
              key={opened.id}
              issueId={opened.id}
              sheet
              onOutcome={(next, closedNow) => {
                // A request that waits, or a close the server confirmed: the sheet goes and the
                // stamp lands. Anything else (a re-check, a reveal) stays in the sheet.
                const waits = next.kind === 'waiting';
                if (!waits && !closedNow) return;
                setOpened(null);
                setOutcome(next);
                fire(waits ? 'SENT FOR APPROVAL' : 'RESOLVED');
                void firstPage('replace');
                void readOpen();
              }}
            />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
