'use client';
import Link from 'next/link';
import type { EarningsPeriod } from '@tipme/contracts';
import { useEarningsPeriod } from '@/app/dashboard/earnings/use-earnings';
import { formatNaira } from '@/lib/demo-amount';
import { periodTitle, previousWords, weekdayBars } from '@/lib/poster-earnings';
import { Bars } from '../lower/bars';
import { Pill } from '../pill';
import { Amount, AmountText } from '../hidden-amount';

const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const PERIODS: [EarningsPeriod, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
];

const chevron = (direction: 'back' | 'next') => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d={direction === 'back' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

/**
 * One week, month or year (Pro), as today's Earnings page shows it, in the poster's card: the
 * period stepped earlier and later, what was received and the change on the one before, the
 * average tip, the best day, tips by day of the week, plain notes and the month's recap link.
 * Every figure and sentence is the API's (useEarningsPeriod is today's hook).
 */
export function EarningsPeriod() {
  const { period, choose, panel, view, step } = useEarningsPeriod();
  const change =
    view && view.changePct !== null
      ? `${view.changePct >= 0 ? 'Up' : 'Down'} ${Math.abs(view.changePct)}% on ${previousWords(view)} (${formatNaira(view.previous.netMinor)})`
      : view && view.previous.tips === 0
        ? `Nothing on ${previousWords(view)}`
        : null;
  return (
    <section className="dpe-card dpe-period dp-rv" aria-labelledby="dpe-period">
      <div className="dpe-phead">
        <h2 id="dpe-period" className="dpe-h2" aria-live="polite">
          {view ? periodTitle(view) : 'Loading'}
        </h2>
        <div className="dpe-step">
          <button
            type="button"
            aria-label="Earlier"
            disabled={!view?.hasEarlier}
            onClick={() => step(-1)}
          >
            {chevron('back')}
          </button>
          <button
            type="button"
            aria-label="Later"
            disabled={!view || !view.complete}
            onClick={() => step(1)}
          >
            {chevron('next')}
          </button>
        </div>
      </div>
      <div
        className="dpe-seg"
        role="group"
        aria-label="Show a week, month or year"
      >
        {PERIODS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={period === value}
            onClick={() => choose(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {!view ? (
        panel.error === 'load' ? (
          <div className="dpe-retry">
            <p>We couldn’t load this period.</p>
            <Pill tone="white" onClick={() => void panel.reload()}>
              Try again
            </Pill>
          </div>
        ) : (
          <div
            className="dpe-wait"
            role="status"
            aria-label="Loading the period"
            aria-busy="true"
          />
        )
      ) : (
        <>
          <dl className="dpe-tiles">
            <div>
              <dt>Received</dt>
              <dd>
                <Amount minor={view.netMinor} />
              </dd>
              {change && (
                <dd className="dpe-sub">
                  <AmountText text={change} />
                </dd>
              )}
            </div>
            <div>
              <dt>Tips</dt>
              <dd>{view.tips}</dd>
              <dd className="dpe-sub">
                {view.previous.tips} on {previousWords(view)}
              </dd>
            </div>
            <div>
              <dt>Average tip</dt>
              <dd>
                {view.averageMinor && view.averageMinor !== '0' ? (
                  <Amount minor={view.averageMinor} />
                ) : (
                  '—'
                )}
              </dd>
              {view.previous.averageMinor &&
                view.previous.averageMinor !== '0' && (
                  <dd className="dpe-sub">
                    <Amount minor={view.previous.averageMinor} /> on{' '}
                    {previousWords(view)}
                  </dd>
                )}
            </div>
            <div>
              <dt>Best day of the week</dt>
              <dd className="dpe-word">
                {view.bestDay
                  ? DAY_NAMES[view.bestDay.weekday]
                  : 'Not enough tips yet'}
              </dd>
              {view.bestDay && (
                <dd className="dpe-sub">
                  {view.bestDay.tips} of {view.tips} tips
                </dd>
              )}
            </div>
          </dl>
          <h3 className="dpe-h3">Tips by day of the week</h3>
          <Bars
            key={`${period}-${view.from}`}
            label={`Tips by day of the week, ${periodTitle(view)}`}
            bars={weekdayBars(view.byWeekday, view.bestDay).map((bar) => ({
              label: bar.label,
              name: bar.name,
              minor: '0',
              text: bar.text,
              scale: bar.scale,
              best: bar.best,
            }))}
          />
          <section className="dpe-notes" aria-labelledby="dpe-notes">
            <h3 id="dpe-notes" className="dpe-h3">
              In {periodTitle(view)}
            </h3>
            <p className="dpe-sub">Plain facts from your tips.</p>
            {view.notes.length > 0 ? (
              <ul>
                {view.notes.map((note) => (
                  <li key={note}>
                    {note}
                    {note.includes('more than once') && (
                      <span className="dpe-sub">
                        {' '}
                        Counts only supporters who chose to be recognised.
                        Others aren’t counted, so the real number may be higher.
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>Notes show once there are at least 10 tips in the period.</p>
            )}
          </section>
          {view.period === 'month' && view.complete && (
            <Link
              className="dp-pill dp-pill-white dpe-recap"
              href={`/dashboard/reports/month/${view.from.slice(0, 7)}`}
            >
              See your {periodTitle(view).split(' ')[0]} recap
            </Link>
          )}
        </>
      )}
    </section>
  );
}
