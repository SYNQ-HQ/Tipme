'use client';
import type { OpsMailSummary } from '@tipme/contracts';
import { PosterSheet } from '@/app/dashboard/poster-more';
import { Banner, Stamp, Tape } from '@/components/dashboard-poster';
import { LineChart } from '@/components/ops/charts';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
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
import { emailHi, mailRow, opsTagClass } from '@/lib/ops-poster';
import { MessageDetails, useEmailConsole } from './email-console';

// The admin Email in the poster style (plan 2026-12-14-ops-poster-platform; reference/admin.html
// OT.email). Presentation only: the period, filters, numbers, list, Show more, an email's reveal,
// timeline and content, and the exports are today's (email-console.tsx).

/** Today's other totals, as stamps under the head; Sent is the giant number. */
const STAMPS: [string, keyof OpsMailSummary['totals']][] = [
  ['Delivered', 'delivered'],
  ['Bounced', 'bounced'],
  ['Spam complaints', 'complained'],
  ['Opened', 'opened'],
  ['Clicked', 'clicked'],
  ['Failed', 'failed'],
];

export function PosterEmail() {
  const access = useOpsAccess();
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
  const hi = emailHi(period);
  const sent = summary?.totals.sent;

  return (
    <div className="dp ops-now ops-platform-poster">
      <PosterHead
        title="Email"
        chip="Email"
        hi={hi}
        big={<GiantCount value={sent ? String(sent.count) : '—'} label={hi} />}
        say={{
          text: 'Every email TipMe sends, without going to the provider.',
          highlight: 'without going to the provider',
        }}
        sticker={{ kind: 'bell', tilt: 12 }}
      >
        {sent && (
          <p className="ops-since dp-rl">{change(sent.changePct, versus)}.</p>
        )}
        <div className="dp-stamps dp-rv">
          {STAMPS.map(([words, key]) => {
            const total = summary?.totals[key];
            return (
              <Stamp
                key={key}
                label={words}
                value={total ? number.format(total.count) : '–'}
                change={{
                  text: total ? change(total.changePct, versus) : '',
                  tone: '',
                }}
              />
            );
          })}
        </div>
      </PosterHead>
      <Tape
        items={(rows ?? []).map((row) => ({
          id: row.id,
          content: mailRow(row).to,
        }))}
        tone="black"
        angle={-2.2}
      />
      <div className="ops-fil dp-rv">
        <select
          className="ops-inp"
          aria-label="Period"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          {Object.entries(PERIODS).map(([value, { label: text }]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <select
          className="ops-inp"
          aria-label="Type"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="">All types</option>
          {[
            ...new Set([...(summary?.types ?? []), ...(type ? [type] : [])]),
          ].map((value) => (
            <option key={value} value={value}>
              {typeLabel(value)}
            </option>
          ))}
        </select>
        <select
          className="ops-inp"
          aria-label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {STATUSES.map((value) => (
            <option key={value} value={value}>
              {typeLabel(value)}
            </option>
          ))}
        </select>
        <select
          className="ops-inp"
          aria-label="Provider"
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
        >
          <option value="">All providers</option>
          {summary?.byProvider.map((p) => (
            <option key={p.provider} value={p.provider}>
              {p.provider}
            </option>
          ))}
        </select>
        <input
          className="ops-inp"
          aria-label="Account (username or user id)"
          placeholder="Account"
          autoComplete="off"
          spellCheck={false}
          value={account}
          maxLength={64}
          onChange={(e) => setAccount(e.target.value)}
        />
        {can(access, 'email.export') && (
          <>
            <button
              type="button"
              className="dp-pill ops-pill-chip ops-pill-sm"
              onClick={() => download('messages')}
            >
              Export emails (CSV)
            </button>
            <button
              type="button"
              className="dp-pill ops-pill-chip ops-pill-sm"
              onClick={() => download('summary')}
            >
              Export numbers (CSV)
            </button>
          </>
        )}
      </div>
      {(numbersFailed || exportFailed || listFailed) && (
        <div className="ops-banners">
          {numbersFailed && (
            <Banner icon="info" title="Couldn’t load the numbers">
              These may be out of date. Please refresh the page.
            </Banner>
          )}
          {exportFailed === 'code' && (
            <Banner icon="info" title="The export needs a fresh code">
              Nothing was downloaded. Choose the export again and enter the code
              from your authenticator app.
            </Banner>
          )}
          {exportFailed === 'failed' && (
            <Banner icon="info" title="The export didn’t finish">
              There may be too many emails. Choose a shorter period or add a
              filter.
            </Banner>
          )}
          {listFailed && (
            <Banner icon="info" title="Couldn’t load the emails">
              This list may be out of date. Please try again.
            </Banner>
          )}
        </div>
      )}
      <OpsCard
        title="Every email created in this period"
        right={
          rows ? (
            <span className="ops-mute">{rows.length} showing</span>
          ) : undefined
        }
      >
        {rows === null ? (
          <p className="ops-mute" role="status">
            Loading the emails
          </p>
        ) : rows.length === 0 ? (
          <p className="ops-mute">
            No emails. Nothing matches this period and these filters.
          </p>
        ) : (
          <OpsTable
            label="Emails"
            head={['To', 'Kind', 'State', 'When']}
            rows={rows.map((row) => {
              const cells = mailRow(row);
              return {
                key: row.id,
                cells: [
                  cells.to,
                  cells.kind,
                  <span key="s" className={opsTagClass(cells.state)}>
                    {cells.state}
                  </span>,
                  when(row.createdAt),
                ],
                onOpen: () => setChosen(row),
                openLabel: `${cells.kind} to ${cells.to}. Open`,
              };
            })}
          />
        )}
      </OpsCard>
      {cursor && (
        <div className="ops-pager">
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            onClick={() => void showMore(cursor)}
          >
            Show more
          </button>
        </div>
      )}
      <div className="ops-dps-page ops-today">
        {summary && (
          <p>
            Delivery rate {rate(summary.rates.delivery)}, open rate{' '}
            {rate(summary.rates.open)}, click rate {rate(summary.rates.click)}.
            Opens are approximate: some mail apps load images automatically.
            {summary.queueAgeSeconds > 0 &&
              ` The oldest waiting email has been queued for ${summary.queueAgeSeconds} seconds.`}
          </p>
        )}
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
        <LineChart
          title="Emails that bounced or failed"
          unit="Emails"
          points={series.map((p) => ({
            label: label(p.date),
            value: p.bounced + p.failed,
          }))}
        />
        {summary && summary.byType.length > 0 && (
          <>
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
          </>
        )}
      </div>
      <PosterSheet
        open={chosen !== null}
        onClose={() => setChosen(null)}
        title={chosen ? typeLabel(chosen.type) : 'This email'}
        testId="email-sheet"
      >
        {chosen && (
          <div className="ops-dps-page" key={chosen.id}>
            <div className="ops-dps-row">
              <div className="ops-dps-txt">
                <b>{when(chosen.createdAt)}</b>
                <small>
                  {chosen.handle ? `@${chosen.handle}, ` : ''}
                  {typeLabel(chosen.status)}
                  {chosen.lastEvent
                    ? `. Last: ${EVENT_LABELS[chosen.lastEvent] ?? chosen.lastEvent}`
                    : ''}
                </small>
              </div>
            </div>
            <MessageDetails row={chosen} />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
