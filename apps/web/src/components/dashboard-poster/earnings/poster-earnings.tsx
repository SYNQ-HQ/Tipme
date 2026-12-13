'use client';
import Link from 'next/link';
import type { EarningsSummary } from '@tipme/contracts';
import { CollectHeldNotes } from '@/components/dashboard/collect-status';
import {
  useEarnings,
  useEarningsTrend,
} from '@/app/dashboard/earnings/use-earnings';
import { formatNaira } from '@/lib/demo-amount';
import {
  averageMinor,
  bestPoint,
  rangeWords,
  tipsWord,
  trendTotal,
} from '@/lib/poster-earnings';
import { Pill } from '../pill';
import { StickerBomb } from '../sticker-bomb';
import { EarningsChart } from './earnings-chart';
import { EarningsHead } from './earnings-head';
import { EarningsPeriod } from './earnings-period';
import { EarningsStamps, type StampFact } from './earnings-stamps';
import { EarningsTape } from './earnings-tape';

type Model = ReturnType<typeof useEarnings>;

/** What TipMe holds for them (You collect), as today's page says it; nothing for everyone else. */
function Held({ held }: { held: Model['held'] }) {
  if (
    !held ||
    (held.keptMinor === '0' &&
      held.onItsWayMinor === '0' &&
      held.refundHeldMinor === '0')
  )
    return null;
  return (
    <p className="dpe-held">
      <CollectHeldNotes summary={held} className="dpe-held__note" />
    </p>
  );
}

/** The summary's own figures, as the tape and the stamps use them. */
const summaryTape = (summary: EarningsSummary | null, pro: boolean) =>
  summary
    ? [
        { id: 'week', minor: summary.thisWeek.netMinor, words: 'this week' },
        { id: 'month', minor: summary.thisMonth.netMinor, words: 'this month' },
        pro
          ? {
              id: 'year',
              minor: summary.thisYear.netMinor,
              words: 'this year',
            }
          : {
              id: 'all',
              minor: summary.allTime.netMinor,
              words: 'in all',
            },
      ]
    : [];

/** Pro: the 12 weeks or months chart, its stamps and the period card. */
function ProEarnings({ model }: { model: Model }) {
  const { unit, setUnit, trend } = useEarningsTrend();
  // A read for the other range is not this range's: nothing shows until its own answer is in.
  const data = trend.data?.unit === unit ? trend.data : null;
  const total = data ? trendTotal(data.points) : null;
  const best = data ? bestPoint(data.points) : null;
  const average = total ? averageMinor(total.netMinor, total.tips) : null;
  const summary = model.summary.data;
  const noun = unit === 'week' ? 'week' : 'month';
  const facts: StampFact[] = [];
  if (total && data) {
    facts.push(
      {
        label: 'Tips',
        value: String(total.tips),
        small: rangeWords(unit),
      },
      {
        label: 'Average tip',
        value: average ? formatNaira(average) : '—',
        small: tipsWord(total.tips),
      },
      {
        label: `Best ${noun}`,
        value: best ? formatNaira(best.point.netMinor) : '—',
        small: best ? tipsWord(best.point.tips) : 'Nothing yet',
      },
    );
  }
  if (summary) {
    const now = unit === 'week' ? summary.thisWeek : summary.thisMonth;
    facts.push({
      label: `This ${noun}`,
      value: formatNaira(now.netMinor),
      small: tipsWord(now.tips),
    });
  }
  return (
    <>
      <EarningsHead
        span={rangeWords(unit)}
        minor={total ? total.netMinor : null}
        tips={total ? total.tips : null}
        failed={!total && trend.error === 'load'}
        onCsv={() => void model.downloadCsv()}
        status={model.download}
        after={<Held held={model.held} />}
        range={
          <div className="dpe-seg" role="group" aria-label="Range">
            {(
              [
                ['week', 'Weeks'],
                ['month', 'Months'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={unit === value}
                onClick={() => setUnit(value)}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />
      <EarningsChart trend={trend} unit={unit} />
      <EarningsTape facts={summaryTape(summary, true)} />
      <EarningsStamps facts={facts} />
      <EarningsPeriod />
    </>
  );
}

/** The Free view's example picture: never the person's own numbers (today's Preview). */
const EXAMPLE = [3, 5, 4, 6, 5, 7, 6, 8, 7, 9, 8, 10];

/** Free: the all-time total, the summary's stamps and what Pro adds. */
function FreeEarnings({ model }: { model: Model }) {
  const summary = model.summary.data;
  const facts: StampFact[] = summary
    ? [
        {
          label: 'This week',
          value: formatNaira(summary.thisWeek.netMinor),
          small: tipsWord(summary.thisWeek.tips),
        },
        {
          label: 'This month',
          value: formatNaira(summary.thisMonth.netMinor),
          small: tipsWord(summary.thisMonth.tips),
        },
        {
          label: 'All time',
          value: formatNaira(summary.allTime.netMinor),
          small: tipsWord(summary.allTime.tips),
        },
      ]
    : [];
  return (
    <>
      <EarningsHead
        span="All time"
        minor={summary ? summary.allTime.netMinor : null}
        tips={summary ? summary.allTime.tips : null}
        onCsv={() => void model.downloadCsv()}
        status={model.download}
        after={<Held held={model.held} />}
      />
      <section
        className="dpe-card dpe-chartcard dpe-preview dp-rv"
        aria-labelledby="dpe-preview"
      >
        <div className="dpe-preview__art" aria-hidden="true">
          <span className="dpe-preview__tag">Example</span>
          <div className="dpe-preview__bars">
            {EXAMPLE.map((value, index) => (
              <span key={index} style={{ height: `${value * 10}%` }} />
            ))}
          </div>
        </div>
        <div className="dpe-preview__copy">
          <h2 id="dpe-preview" className="dpe-h2">
            See how your appreciation grows
          </h2>
          <p>
            With TipMe Pro: 12 weeks or 12 months at a glance, your average tip,
            your best day, the change on last month, and plain notes like “Most
            of your tips came on Saturdays.”
          </p>
          <Pill tone="white" href="/pro">
            See TipMe Pro
          </Pill>
        </div>
      </section>
      <EarningsTape facts={summaryTape(summary, false)} />
      <EarningsStamps facts={facts} />
    </>
  );
}

/**
 * The poster Earnings behind the dashboard_poster switch (reference every-screen.html #/earnings,
 * html.ltype, on the ink scene). Presentation only: today's Earnings page calls the same hooks
 * (use-earnings.ts), so the reads, the plan check and the CSV are the same.
 */
export function PosterEarnings() {
  const model = useEarnings();
  const failed = model.summary.error === 'load' && !model.summary.data;
  return (
    <div className="dp dpe">
      {failed ? (
        <section className="dp-failed" aria-labelledby="dpe-failed">
          <h1 id="dpe-failed">That didn’t load.</h1>
          <div className="dp-failed-acts">
            <Pill tone="white" onClick={() => void model.summary.reload()}>
              Try again
            </Pill>
            <Link className="dp-failed-link" href="/dashboard/help">
              Tell us
            </Link>
          </div>
        </section>
      ) : (
        <>
          {model.pro ? (
            <ProEarnings model={model} />
          ) : (
            <FreeEarnings model={model} />
          )}
        </>
      )}
      <StickerBomb />
    </div>
  );
}
