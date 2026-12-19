'use client';
import Link from 'next/link';
import type { EarningsSummary } from '@tipme/contracts';
import { CollectHeldNotes } from '@/components/dashboard/collect-status';
import {
  useEarnings,
  useEarningsFigures,
  useEarningsTrend,
  useProPriceMinor,
} from '@/app/dashboard/earnings/use-earnings';
import { formatNaira } from '@/lib/demo-amount';
import {
  averageMinor,
  bestPoint,
  feesWords,
  monthYear,
  rangeWords,
  sourceShares,
  tipsWord,
  trendBars,
  trendTotal,
} from '@/lib/poster-earnings';
import { Pill } from '../pill';
import { StickerBomb } from '../sticker-bomb';
import { EarningsChart } from './earnings-chart';
import { EarningsHead } from './earnings-head';
import { EarningsPeriod } from './earnings-period';
import { EarningsSources, ProKeptCard } from './earnings-sources';
import { EarningsStamps, type StampFact } from './earnings-stamps';
import { EarningsTape } from './earnings-tape';
import { Amount } from '../hidden-amount';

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
      <CollectHeldNotes
        summary={held}
        className="dpe-held__note"
        amount={(minor) => <Amount minor={minor} />}
      />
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
  const bestLabel =
    data && best ? trendBars(data.points, unit)[best.index]?.label : undefined;
  // The figures under the chart: the same span, as the API counts it (the stamps wait for them).
  const figuresRead = useEarningsFigures(unit);
  const figures = figuresRead.data?.unit === unit ? figuresRead.data : null;
  const priceMinor = useProPriceMinor();
  const noun = unit === 'year' ? 'year' : unit === 'week' ? 'week' : 'month';
  const facts: StampFact[] = [];
  if (total && data && figures) {
    // The reference's four: what supporters gave, the average before the fee, the fees, the best.
    facts.push(
      {
        label: 'Supporters gave',
        value: formatNaira(figures.grossMinor),
        small: 'before the fee',
      },
      {
        label: 'Average tip',
        value: figures.averageGrossMinor
          ? formatNaira(figures.averageGrossMinor)
          : '—',
        small: tipsWord(figures.tips),
      },
      {
        label: 'Fees paid',
        value: formatNaira(figures.feesMinor),
        small:
          feesWords(figures.grossMinor, figures.feesMinor) ?? 'Nothing yet',
      },
      {
        label: `Best ${noun}`,
        value: best ? formatNaira(best.point.netMinor) : '—',
        small: best ? (bestLabel ?? 'Nothing yet') : 'Nothing yet',
      },
    );
  } else if (total && data && figuresRead.error === 'load') {
    // The figures could not be read: what the chart's own points say.
    facts.push(
      { label: 'Tips', value: String(total.tips), small: rangeWords(unit) },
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
  const shares = figures ? sourceShares(figures.sources) : [];
  // Where tips came from runs the tape (reference ltape); the summary's own figures until they are in.
  const tape =
    figures && shares.length > 0
      ? shares.map((share) => ({
          id: share.key,
          content: (
            <>
              <b>{share.percent}%</b> {share.label}
            </>
          ),
        }))
      : null;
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
                ['year', 'Years'],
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
      {tape ? (
        <EarningsTape items={tape} />
      ) : figuresRead.error === 'load' ? (
        <EarningsTape facts={summaryTape(summary, true)} />
      ) : null}
      <EarningsStamps facts={facts} />
      {figures ? (
        <div className="dpe-pair">
          <EarningsSources figures={figures} />
          <ProKeptCard figures={figures} unit={unit} priceMinor={priceMinor} />
        </div>
      ) : null}
      <EarningsPeriod />
    </>
  );
}

/** The Free view's example picture: never the person's own numbers (today's Preview). */
const EXAMPLE = [3, 5, 4, 6, 5, 7, 6, 8, 7, 9, 8, 10];

/** Free: the all-time total, the summary's stamps and what Pro adds. */
function FreeEarnings({ model }: { model: Model }) {
  const summary = model.summary.data;
  // The figures for all time, as the Pro view has them for its span (Free reads all time only).
  const figuresRead = useEarningsFigures('all');
  const figures = figuresRead.data?.unit === 'all' ? figuresRead.data : null;
  const priceMinor = useProPriceMinor();
  const facts: StampFact[] = [];
  if (figures) {
    facts.push(
      {
        label: 'Supporters gave',
        value: formatNaira(figures.grossMinor),
        small: 'before the fee',
      },
      {
        label: 'Average tip',
        value: figures.averageGrossMinor
          ? formatNaira(figures.averageGrossMinor)
          : '—',
        small: tipsWord(figures.tips),
      },
      {
        label: 'Fees paid',
        value: formatNaira(figures.feesMinor),
        small:
          feesWords(figures.grossMinor, figures.feesMinor, 'free') ??
          'Nothing yet',
      },
      {
        label: 'Best month',
        value: figures.best ? formatNaira(figures.best.netMinor) : '—',
        small: figures.best ? monthYear(figures.best.from) : 'Nothing yet',
      },
    );
  } else if (summary && figuresRead.error === 'load') {
    // The figures could not be read: the summary's own totals.
    facts.push(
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
    );
  }
  const shares = figures ? sourceShares(figures.sources) : [];
  const tape =
    figures && shares.length > 0
      ? shares.map((share) => ({
          id: share.key,
          content: (
            <>
              <b>{share.percent}%</b> {share.label}
            </>
          ),
        }))
      : null;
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
      {tape ? (
        <EarningsTape items={tape} />
      ) : figuresRead.error === 'load' ? (
        <EarningsTape facts={summaryTape(summary, false)} />
      ) : null}
      <EarningsStamps facts={facts} />
      {figures ? (
        <div className="dpe-pair">
          <EarningsSources figures={figures} />
          <ProKeptCard figures={figures} unit="all" priceMinor={priceMinor} />
        </div>
      ) : null}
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
