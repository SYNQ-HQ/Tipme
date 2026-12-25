'use client';
import { useState, type ReactNode } from 'react';
import type { EarningsPeriod, EarningsPeriodView } from '@tipme/contracts';
import { useEarningsPeriod } from '@/app/dashboard/earnings/use-earnings';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { periodTitle, tipsWord, weekdayBars } from '@/lib/poster-earnings';
import {
  FACTS_FROM,
  periodChange,
  periodFacts,
  periodShown,
  whenBefore,
} from '@/lib/redesign-earnings';
import { Chart } from './chart';
import { Bone, GoRow, Money, Sentence } from './parts';

const PERIODS: [EarningsPeriod, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
];

/** One week, month or year (Pro), stepped earlier and later. */
export function EarningsPeriodCard() {
  const {
    period,
    at,
    choose,
    panel,
    view: read,
    step,
  } = useEarningsPeriod('week');
  const [busy, setBusy] = useState(false);
  // While the next one is read, or can't be, the last one never stands under its name.
  const view = read && periodShown(read, period, at) ? read : null;
  const failed = !view && panel.error !== null;
  return (
    <section className="dr-card" aria-label="One week, month or year">
      <div
        className="dr-filters dr-filters--first"
        role="group"
        aria-label="Period"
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
      {/* Never `disabled`: the button pressed keeps the keyboard while the next one is read. */}
      <div className="dr-stepper">
        <button
          type="button"
          className="dps-icon"
          aria-label="Earlier"
          aria-disabled={!view?.hasEarlier}
          onClick={() => view?.hasEarlier && step(-1)}
        >
          <NavIcon name="chev" />
        </button>
        <h2 aria-live="polite">
          {view ? periodTitle(view) : failed ? 'Not loaded' : 'Loading'}
          {view && !view.complete && <span> so far</span>}
        </h2>
        <button
          type="button"
          className="dps-icon"
          aria-label="Later"
          aria-disabled={!view?.complete}
          onClick={() => view?.complete && step(1)}
        >
          <NavIcon name="chev" />
        </button>
      </div>
      {view ? (
        <Period view={view} />
      ) : failed ? (
        <div className="dr-part-failed" role="alert">
          <p className="dr-quiet">We couldn’t load this period.</p>
          <button
            type="button"
            className="dr-btn dr-btn--small"
            aria-busy={busy}
            onClick={() => {
              if (busy) return;
              setBusy(true);
              void panel.reload().finally(() => setBusy(false));
            }}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="dr-bones dr-period-wait" role="status">
          <span className="sr-only">Loading this period</span>
          <Bone height={44} />
          <Bone height={44} />
          <Bone height={44} />
          <Bone height={90} />
        </div>
      )}
    </section>
  );
}

function Fact({
  label,
  small,
  children,
}: {
  label: string;
  small?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="dr-fact">
      <dt>
        {label}
        {small && <small>{small}</small>}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

function Period({ view }: { view: EarningsPeriodView }) {
  const change = periodChange(view);
  const { facts, optIn, more } = periodFacts(view);
  const bars = weekdayBars(view.byWeekday, view.bestDay);
  const best = bars.find((bar) => bar.best);
  const average = view.averageMinor;
  return (
    <>
      <dl data-testid="earnings-period">
        <Fact label="You kept" small={change && <Sentence text={change} />}>
          <Money minor={view.netMinor} />
        </Fact>
        <Fact
          label="Tips"
          small={`${view.previous.tips.toLocaleString('en-NG')} ${whenBefore(view)}`}
        >
          {view.tips.toLocaleString('en-NG')}
        </Fact>
        <Fact label="Average tip" small="After TipMe’s fee">
          {average ? <Money minor={average} /> : 'None yet'}
        </Fact>
        <Fact
          label="Best day"
          small={
            view.bestDay && `${view.bestDay.tips} of ${tipsWord(view.tips)}`
          }
        >
          {best ? best.name : 'Not enough tips yet'}
        </Fact>
      </dl>
      {view.tips > 0 && (
        <>
          <h3 className="dr-chart-title">By day of the week</h3>
          <Chart
            words={`Tips by day of the week: ${bars.map((bar) => `${bar.name} ${bar.text}`).join(', ')}`}
            bars={bars.map((bar) => ({ ...bar, key: bar.name }))}
          />
        </>
      )}
      {facts.length > 0 && (
        <ul className="dr-facts">
          {facts.map((fact) => (
            <li key={fact}>
              <Sentence text={fact} />
            </li>
          ))}
        </ul>
      )}
      {optIn && (
        <p className="dr-small dr-facts__fine">
          Counts only supporters who chose to be recognised, so the real number
          may be higher.
        </p>
      )}
      {more && (
        <p className="dr-small dr-facts__fine">
          More facts show once there are {FACTS_FROM} tips in the period.
        </p>
      )}
      {view.period === 'month' && view.complete && (
        <GoRow
          title={`See your ${periodTitle(view).split(' ')[0]} recap`}
          href={`/dashboard/reports/month/${view.from.slice(0, 7)}`}
        />
      )}
    </>
  );
}
