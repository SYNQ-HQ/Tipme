'use client';
import Link from 'next/link';
import type { MyTipRow } from '@tipme/contracts';
import { Button, EmptySlip, InputField, Skeleton, Stamp } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { dayKey, timeOf } from '@/lib/lagos-time';
import { Money } from '@/components/money';
import { useTips, type TipsFilter } from './use-tips';

// Today's Tips page. Its state, reads and requests live in useTips() (shared with the poster Tips
// behind dashboard_poster); this file only shows them, as before.

const filters: { value: TipsFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'notes', label: 'With a note' },
  { value: 'confirming', label: 'Being confirmed' },
];
// A paid tip says nothing extra; any other state is said in words, never by colour alone.
const stateText = {
  confirming: 'Being confirmed',
  failed: 'Declined',
  cancelled: 'Expired',
} as const;
// The word is the stamp (D1, ScreenTips); the tone is a second signal, never the only one.
const stateTone = {
  confirming: 'wait',
  failed: 'bad',
  cancelled: 'bad',
} as const;

function dayTitle(key: string, now: number) {
  if (key === dayKey(new Date(now).toISOString())) return 'Today';
  if (key === dayKey(new Date(now - 86_400_000).toISOString()))
    return 'Yesterday';
  return new Date(`${key}T12:00:00Z`).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Rows grouped by Lagos day, newest first, keeping the API's order. */
function byDay(items: MyTipRow[]) {
  const days: { key: string; rows: MyTipRow[] }[] = [];
  for (const tip of items) {
    const key = dayKey(tip.at);
    const last = days[days.length - 1];
    if (last?.key === key) last.rows.push(tip);
    else days.push({ key, rows: [tip] });
  }
  return days;
}

export default function TipsPage() {
  const {
    id,
    canSearch,
    filter,
    setFilter,
    query,
    setQuery,
    searched,
    items,
    next,
    showMore,
    error,
    reload,
    totals,
    newTips,
    inPlace,
    showNewTips,
    download,
    downloadCsv,
    now,
  } = useTips();

  if (error === 'load' && !items)
    return <LoadFailed title="We couldn’t load your tips" onRetry={reload} />;

  // No tip at all yet (not a filter or a search that found none): the shared empty state, with no
  // CSV, search or filters for a list that has nothing in it (DECISION-LOG: EmptySlip).
  const none =
    items !== null && items.length === 0 && filter === 'all' && !searched;

  return (
    <div className="dashboard-section tips-page">
      <header className="tips-head">
        <h1>Your tips</h1>
      </header>
      {/* D1: on a desktop this column stands beside the list and stays in view: the totals as a
          small instrument, the CSV and the controls. On a phone it keeps today's place, above. */}
      {!none && (
        <div className="tips-aside">
          {totals.data && totals.data.paidTipCount > 0 && (
            <p className="tips-total">
              <strong>
                <Money minor={totals.data.receivedNetMinor} />
              </strong>{' '}
              from {totals.data.paidTipCount}{' '}
              {totals.data.paidTipCount === 1 ? 'tip' : 'tips'} so far
            </p>
          )}
          {/* The same button as on Earnings (UI-20). */}
          <Button variant="secondary" onClick={() => void downloadCsv()}>
            Download as CSV
          </Button>
          <p role="status" className="tm-hint tips-status">
            {download}
          </p>
          <div className="tips-controls">
            {canSearch && (
              <InputField
                id={`${id}-search`}
                label="Search"
                type="search"
                autoComplete="off"
                hint="A supporter’s name, an amount like 2,000, or the end of a reference."
                maxLength={100}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
            <div className="filter-row" role="group" aria-label="Show">
              {filters.map((option) => (
                <Button
                  key={option.value}
                  variant={filter === option.value ? 'primary' : 'secondary'}
                  aria-pressed={filter === option.value}
                  onClick={() => setFilter(option.value)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="tips-main">
        {/* Always present, so screen readers announce a search with no results. */}
        <p role="status" className="tm-hint">
          {items && items.length === 0 && searched
            ? `No tips match “${searched}”.`
            : ''}
          {error === 'refresh' ? 'Couldn’t refresh' : ''}
        </p>
        {newTips && !inPlace && (
          <p className="tips-new">
            <Button variant="secondary" onClick={showNewTips}>
              New tips: show
            </Button>
          </p>
        )}
        {!items ? (
          <Skeleton label="Loading your tips" />
        ) : items.length === 0 ? (
          searched ? null : none ? (
            <EmptySlip title="No tips here yet.">
              <p>Each tip shows here once it’s paid, with any note.</p>
            </EmptySlip>
          ) : (
            <p>No tips here yet.</p>
          )
        ) : (
          byDay(items).map((day) => {
            const title = dayTitle(day.key, now);
            return (
              <section key={day.key} aria-label={title} className="tips-day">
                <h2>{title}</h2>
                <ul className="tips-list">
                  {day.rows.map((tip) => (
                    <li key={tip.tipId}>
                      <Link
                        href={`/dashboard/tips/${tip.tipId}`}
                        className="tip-row"
                        data-state={tip.state}
                      >
                        <span className="tip-row__who">
                          <strong>
                            <span className="sr-only">Tip from </span>
                            {tip.supporterLabel ?? 'Anonymous'}
                          </strong>
                          <small>
                            {timeOf(tip.at)}
                            {tip.hasMessage && ' · with a note'}
                          </small>
                          {tip.state !== 'paid' && (
                            <Stamp
                              tone={stateTone[tip.state]}
                              className="tip-row__state"
                            >
                              {stateText[tip.state]}
                            </Stamp>
                          )}
                        </span>
                        <span className="tip-row__money">
                          <strong>
                            <Money minor={Number(tip.netMinor)} />
                          </strong>
                          <small>
                            from <Money minor={Number(tip.grossMinor)} />
                          </small>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
        {next && (
          <Button variant="secondary" onClick={() => void showMore()}>
            Show more
          </Button>
        )}
      </div>
    </div>
  );
}
