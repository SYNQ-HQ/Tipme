'use client';
import { useId } from 'react';
import type { OpsMailSummary } from '@tipme/contracts';
import { Button, Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { LineChart, Tile } from '@/components/ops/charts';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import {
  change,
  EVENT_LABELS,
  number,
  PERIODS,
  rate,
  STATUSES,
  typeLabel,
} from '@/lib/ops-email-words';
import { MessageDrawer, useEmailConsole } from './email-console';
import { PosterEmail } from './poster-email';

export default function EmailConsolePage() {
  // The dashboard_poster switch on: the poster Email (plan 2026-12-14-ops-poster-platform), with
  // the same reads, reveal and exports.
  if (useOpsPosterOn()) return <PosterEmail />;
  return <TodaysEmail />;
}

function TodaysEmail() {
  const access = useOpsAccess();
  const id = useId();
  const {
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
  } = useEmailConsole();
  const tile = (label: string, key: keyof OpsMailSummary['totals']) => {
    const total = summary?.totals[key];
    return (
      <Tile
        key={key}
        label={label}
        value={total ? number.format(total.count) : '–'}
        previous={total ? change(total.changePct, versus) : ''}
      />
    );
  };
  return (
    <div className="ops-page-body">
      <h1>Email</h1>
      <p>Every email TipMe sends, without going to the provider.</p>
      <div className="ops-filters">
        <div className="tm-field">
          <label htmlFor={`${id}-period`}>Period</label>
          <select
            id={`${id}-period`}
            className="tm-input"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {Object.entries(PERIODS).map(([value, { label: text }]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </div>
      </div>
      {numbersFailed && (
        <Slip dense tone="error" title="Couldn’t load the numbers">
          These may be out of date. Please refresh the page.
        </Slip>
      )}
      <div className="ops-tiles">
        {tile('Sent', 'sent')}
        {tile('Delivered', 'delivered')}
        {tile('Bounced', 'bounced')}
        {tile('Spam complaints', 'complained')}
        {tile('Opened', 'opened')}
        {tile('Clicked', 'clicked')}
        {tile('Failed', 'failed')}
      </div>
      {summary && (
        <p>
          Delivery rate {rate(summary.rates.delivery)}, open rate{' '}
          {rate(summary.rates.open)}, click rate {rate(summary.rates.click)}.
          Opens are approximate: some mail apps load images automatically.
          {summary.queueAgeSeconds > 0 &&
            ` The oldest waiting email has been queued for ${summary.queueAgeSeconds} seconds.`}
        </p>
      )}
      <Card className="settings-section">
        <LineChart
          title={`Emails sent (faint line: ${versus})`}
          unit="Emails"
          points={series.map((p) => ({ label: label(p.date), value: p.sent }))}
          {...(hourly
            ? {}
            : {
                previous: series.map((p) => ({
                  label: label(p.date),
                  value: p.previousSent,
                })),
              })}
        />
      </Card>
      <Card className="settings-section">
        <LineChart
          title="Emails that bounced or failed"
          unit="Emails"
          points={series.map((p) => ({
            label: label(p.date),
            value: p.bounced + p.failed,
          }))}
        />
      </Card>
      {summary && summary.byType.length > 0 && (
        <Card className="settings-section">
          <h2>By type</h2>
          <ul className="ops-list">
            {summary.byType.map((row) => (
              <li key={row.type}>
                {typeLabel(row.type)}: {number.format(row.sent)} (
                {number.format(row.previous)} {versus})
              </li>
            ))}
          </ul>
          <h2>By category</h2>
          <ul className="ops-list">
            {summary.byCategory.map((row) => (
              <li key={row.category}>
                {typeLabel(row.category)}: {number.format(row.sent)} (
                {number.format(row.previous)} {versus})
              </li>
            ))}
          </ul>
          <h2>By provider</h2>
          <ul className="ops-list">
            {summary.byProvider.map((row) => (
              <li key={row.provider}>
                {row.provider}: {number.format(row.sent)} (
                {number.format(row.previous)} {versus})
              </li>
            ))}
          </ul>
        </Card>
      )}
      <h2>Every email created in this period</h2>
      <div className="ops-filters">
        <div className="tm-field">
          <label htmlFor={`${id}-type`}>Type</label>
          <select
            id={`${id}-type`}
            className="tm-input"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">All</option>
            {[
              ...new Set([...(summary?.types ?? []), ...(type ? [type] : [])]),
            ].map((value) => (
              <option key={value} value={value}>
                {typeLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-status`}>Status</label>
          <select
            id={`${id}-status`}
            className="tm-input"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {typeLabel(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-provider`}>Provider</label>
          <select
            id={`${id}-provider`}
            className="tm-input"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="">All</option>
            {summary?.byProvider.map((p) => (
              <option key={p.provider} value={p.provider}>
                {p.provider}
              </option>
            ))}
          </select>
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-account`}>Account (username or user id)</label>
          <input
            id={`${id}-account`}
            className="tm-input"
            value={account}
            maxLength={64}
            onChange={(e) => setAccount(e.target.value)}
          />
        </div>
      </div>
      {can(access, 'email.export') && (
        <div className="ops-actions">
          <Button variant="secondary" onClick={() => download('messages')}>
            Export emails (CSV)
          </Button>
          <Button variant="secondary" onClick={() => download('summary')}>
            Export numbers (CSV)
          </Button>
        </div>
      )}
      {exportFailed === 'code' && (
        <Slip dense tone="neutral" title="The export needs a fresh code">
          Nothing was downloaded. Choose the export again and enter the code
          from your authenticator app.
        </Slip>
      )}
      {exportFailed === 'failed' && (
        <Slip dense tone="error" title="The export didn’t finish">
          There may be too many emails. Choose a shorter period or add a filter.
        </Slip>
      )}
      {listFailed && (
        <Slip dense tone="error" title="Couldn’t load the emails">
          This list may be out of date. Please try again.
        </Slip>
      )}
      {chosen && <MessageDrawer key={chosen.id} row={chosen} />}
      {rows === null ? (
        <Skeleton />
      ) : rows.length === 0 ? (
        <EmptyWell title="No emails" headingLevel={3}>
          <p>Nothing matches this period and these filters.</p>
        </EmptyWell>
      ) : (
        <ul className="ops-list">
          {rows.map((row) => (
            <li key={row.id} className="ops-row">
              <Button variant="quiet" onClick={() => setChosen(row)}>
                {typeLabel(row.type)} to {row.toHint}
              </Button>
              <p>
                {when(row.createdAt)}
                {row.handle ? `, @${row.handle}` : ''}, {typeLabel(row.status)}
                {row.lastEvent
                  ? `. Last: ${EVENT_LABELS[row.lastEvent] ?? row.lastEvent}`
                  : ''}
                {row.provider ? ` (${row.provider})` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
      {cursor && (
        <Button variant="secondary" onClick={() => void showMore(cursor)}>
          Show more
        </Button>
      )}
    </div>
  );
}
