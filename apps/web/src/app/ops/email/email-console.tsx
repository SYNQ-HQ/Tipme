'use client';
// Ops → Email's logic, lifted unchanged out of page.tsx so today's page and the poster Email (plan
// 2026-12-14-ops-poster-platform) share one path: the console's reads, filters and exports, and an
// email's details (reveal with a reason, timeline, content). Staff-only: provider names show.
import { useEffect, useRef, useState } from 'react';
import type {
  OpsMailContent,
  OpsMailRow,
  OpsMailSeriesPoint,
  OpsMailSummary,
  OpsMailTimelineEvent,
} from '@tipme/contracts';
import { Button, Card, Skeleton, Slip } from '@tipme/ui';
import { ReasonAction } from '@/components/ops/reason-action';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { readFailure } from '@/lib/ops-answers';
import { opsDownload, opsFetch } from '@/lib/ops-staff-api';
import { EVENT_LABELS, PERIODS, typeLabel } from '@/lib/ops-email-words';

/** One email's details: the address (revealed with a reason), its timeline and its content. */
export function MessageDetails({ row }: { row: OpsMailRow }) {
  const access = useOpsAccess();
  const [timeline, setTimeline] = useState<OpsMailTimelineEvent[] | null>(null);
  const [content, setContent] = useState<OpsMailContent | null>(null);
  const [address, setAddress] = useState<string | null | undefined>(undefined);
  const [unread, setUnread] = useState('');
  const canRead = can(access, 'email.read');
  useEffect(() => {
    if (!canRead) return;
    void opsFetch<OpsMailTimelineEvent[]>(
      `/v1/ops/email/messages/${row.id}/timeline`,
    ).then((result) => {
      setTimeline(result.ok ? result.data : []);
      if (!result.ok) setUnread(readFailure(result, 'this email').words);
    });
  }, [row.id, canRead]);
  return (
    <>
      <p>
        To {address ?? row.toHint}
        {row.provider ? `, sent through ${row.provider}` : ''}.
      </p>
      {can(access, 'private.view') && address === undefined && (
        <ReasonAction
          open="Reveal the address"
          field="Why do you need the full address?"
          submit="Reveal"
          onSubmit={async (reason) => {
            const result = await opsFetch<{ address: string | null }>(
              `/v1/ops/email/messages/${row.id}/reveal-recipient`,
              { method: 'POST', body: { reason } },
            );
            if (!result.ok) return 'That didn’t go through. Please try again.';
            setAddress(
              result.data.address ??
                `${row.toHint} (full address deleted after 7 days)`,
            );
            return null;
          }}
        />
      )}
      {unread && (
        <Slip dense tone="error" title="Couldn’t load all of this email">
          {unread}
        </Slip>
      )}
      {!canRead ? null : timeline === null ? (
        <Skeleton />
      ) : (
        <ol className="ops-list">
          {timeline.map((event, i) => (
            <li key={`${event.kind}-${i}`}>
              {event.kind === 'sent' && event.provider
                ? `Sent through ${event.provider}`
                : (EVENT_LABELS[event.kind] ?? event.kind)}
              {event.linkKey ? `: ${event.linkKey.replace(/_/g, ' ')}` : ''},{' '}
              {when(event.occurredAt)}
            </li>
          ))}
        </ol>
      )}
      {!canRead ? null : content === null ? (
        <Button
          variant="secondary"
          onClick={() =>
            void opsFetch<OpsMailContent>(
              `/v1/ops/email/messages/${row.id}/content`,
            ).then((result) => {
              if (result.ok) {
                setUnread('');
                setContent(result.data);
              } else setUnread(readFailure(result, 'this email').words);
            })
          }
        >
          View email
        </Button>
      ) : content.status === 'withheld' ? (
        <Slip dense tone="neutral" title="Content withheld">
          This email contains a sign-in or recovery code, or has no saved copy,
          so it can’t be shown.
        </Slip>
      ) : (
        <>
          <p>
            <strong>{content.subject}</strong>
          </p>
          {/* sandbox="": no scripts, no same-origin access, links can't navigate this page. */}
          <iframe
            className="ops-email-preview"
            title={`Email: ${content.subject}`}
            sandbox=""
            srcDoc={content.html}
          />
        </>
      )}
      {row.providerMessageId && (
        <p>Provider message id: {row.providerMessageId}</p>
      )}
    </>
  );
}

/** Today's drawer above the list: the email's kind, then its details. */
export function MessageDrawer({ row }: { row: OpsMailRow }) {
  const region = useRef<HTMLDivElement>(null);
  // It opens above the list, so take focus (and the view) there.
  useEffect(() => {
    region.current?.focus();
    region.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <div ref={region} tabIndex={-1} role="region" aria-label="This email">
      <Card className="settings-section">
        <h2>{typeLabel(row.type)}</h2>
        <MessageDetails row={row} />
      </Card>
    </div>
  );
}

/**
 * The console's state and reads: the period, the filters (an account after a pause), the numbers,
 * the list and Show more (only the newest answer applies), and the CSV exports.
 */
export function useEmailConsole() {
  const [period, setPeriod] = useState('this_month');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [account, setAccount] = useState('');
  const [summary, setSummary] = useState<OpsMailSummary | null>(null);
  const [series, setSeries] = useState<OpsMailSeriesPoint[]>([]);
  const [rows, setRows] = useState<OpsMailRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [chosen, setChosen] = useState<OpsMailRow | null>(null);
  const [numbersFailed, setNumbersFailed] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [provider, setProvider] = useState('');
  const versus = PERIODS[period]?.versus ?? 'the period before';

  // Each response is ignored once a newer choice has been made.
  useEffect(() => {
    let current = true;
    void opsFetch<OpsMailSummary>(
      `/v1/ops/email/summary?period=${period}`,
    ).then((result) => {
      if (!current) return;
      setNumbersFailed(!result.ok);
      if (result.ok) setSummary(result.data);
    });
    void opsFetch<OpsMailSeriesPoint[]>(
      `/v1/ops/email/series?period=${period}`,
    ).then((result) => {
      if (!current) return;
      if (result.ok) setSeries(result.data);
      else setNumbersFailed(true);
    });
    return () => {
      current = false;
    };
  }, [period]);

  // Typing an account waits for a pause, so it isn't a request per keystroke.
  const [accountQuery, setAccountQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setAccountQuery(account.trim()), 300);
    return () => clearTimeout(timer);
  }, [account]);

  const filterQuery = () => {
    const query = new URLSearchParams({ period });
    if (type) query.set('type', type);
    if (status) query.set('status', status);
    if (provider) query.set('provider', provider);
    if (accountQuery) query.set('account', accountQuery);
    return query;
  };
  const query = filterQuery().toString();
  type Page = { rows: OpsMailRow[]; nextCursor: string | null };
  useEffect(() => {
    let current = true;
    void opsFetch<Page>(`/v1/ops/email/messages?${query}`).then((result) => {
      if (!current) return;
      setListFailed(!result.ok);
      if (!result.ok) return;
      setRows(result.data.rows);
      setCursor(result.data.nextCursor);
    });
    return () => {
      current = false;
    };
  }, [query]);
  const showMore = async (after: string) => {
    const asked = query;
    const result = await opsFetch<Page>(
      `/v1/ops/email/messages?${asked}&cursor=${encodeURIComponent(after)}`,
    );
    if (asked !== latestQuery.current) return;
    setListFailed(!result.ok);
    if (!result.ok) return;
    setRows((current) => [...(current ?? []), ...result.data.rows]);
    setCursor(result.data.nextCursor);
  };
  const latestQuery = useRef(query);
  useEffect(() => {
    latestQuery.current = query;
  }, [query]);
  const [exportFailed, setExportFailed] = useState<'code' | 'failed' | null>(
    null,
  );

  const download = (kind: 'summary' | 'messages') =>
    void opsDownload(
      `/v1/ops/email/export.csv?${query}&kind=${kind}`,
      `tipme-email-${kind}-${period}.csv`,
    ).then((result) =>
      setExportFailed(
        result.ok
          ? null
          : result.code === 'FRESH_CODE_REQUIRED'
            ? 'code'
            : 'failed',
      ),
    );
  const hourly = period === 'today';
  const label = (date: string) => (hourly ? `${date.slice(11)}:00` : date);

  return {
    period,
    setPeriod,
    type,
    setType,
    status,
    setStatus,
    account,
    setAccount,
    summary,
    series,
    rows,
    cursor,
    chosen,
    setChosen,
    numbersFailed,
    listFailed,
    provider,
    setProvider,
    versus,
    showMore,
    exportFailed,
    download,
    hourly,
    label,
  };
}
