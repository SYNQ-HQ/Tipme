'use client';
import Link from 'next/link';
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { DashboardSummary, EarningsFigures } from '@tipme/contracts';
import {
  useEarnings,
  useEarningsFigures,
  useEarningsTrend,
  useProPriceMinor,
} from '@/app/dashboard/earnings/use-earnings';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { updatedLabel } from '@/lib/live-merge';
import {
  averageMinor,
  monthYear,
  sourceShares,
  trendBars,
  trendTotal,
  type TrendUnit,
} from '@/lib/poster-earnings';
import { PLAN_HREF } from '@/lib/pro-buy';
import {
  bestTile,
  chartWords,
  earnedFrom,
  feeLabel,
  freeProLine,
  heldNotices,
  proKeptLine,
  tipCount,
} from '@/lib/redesign-earnings';
import { Chart } from './chart';
import { EarningsPeriodCard } from './earnings-period';
import { LookBackRows } from './look-back';
import { CardLink, LoadFailedCard, Bone, Money } from './parts';

/**
 * The redesigned Earnings (approved on the review board, 24 Dec 2026). Drawing only: every read is
 * use-earnings.ts, which today's Earnings calls too.
 */
export function RedesignEarnings() {
  const model = useEarnings();
  const online = useOnline();
  const summary = model.summary.data;
  const any = summary !== null && summary.allTime.tips > 0;
  return (
    <>
      <div className="dr-title dr-title--earn">
        <h1>Earnings</h1>
        {any && (
          <button
            type="button"
            className="dr-btn dr-btn--ground dr-btn--small"
            disabled={!online}
            onClick={() => void model.downloadCsv()}
          >
            {online ? 'Download' : 'Download when online'}
          </button>
        )}
      </div>
      <p role="status" className="dr-said-so">
        {model.download}
      </p>
      {model.summary.error === 'refresh' && model.summary.updatedAt && (
        <p className="dr-sub">{updatedLabel(model.summary.updatedAt)}</p>
      )}
      {!summary ? (
        model.summary.error ? (
          <LoadFailedCard onRetry={model.summary.reload} />
        ) : (
          <Waiting />
        )
      ) : !any ? (
        <NoEarnings />
      ) : (
        <>
          {model.held && <Held summary={model.held} />}
          {model.pro ? (
            <ProEarnings />
          ) : (
            <FreeEarnings
              netMinor={summary.allTime.netMinor}
              tips={summary.allTime.tips}
            />
          )}
        </>
      )}
    </>
  );
}

function Waiting() {
  return (
    <div role="status">
      <span className="sr-only">Loading your earnings</span>
      <div className="dr-card dr-bones">
        <Bone height={44} width="min(330px, 100%)" />
        <Bone height={32} width="200px" />
        <Bone height={110} />
      </div>
      <TilesWaiting />
      <div className="dr-grid">
        <div className="dr-card dr-bones">
          <Bone height={220} />
        </div>
        <div className="dr-card dr-bones">
          <Bone height={220} />
        </div>
      </div>
    </div>
  );
}

function NoEarnings() {
  const { share, shared } = useShareLink();
  return (
    <section className="dr-card">
      <p className="dr-lead">Your earnings start with your first tip</p>
      <p className="dr-quiet">
        Share your link or put your QR where people can see it.
      </p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          onClick={() => void share()}
        >
          Share my link
        </button>
        <span role="status">{shared}</span>
      </div>
    </section>
  );
}

/** Money counted here that can't be withdrawn yet (You collect); nothing for everyone else. */
function Held({ summary }: { summary: DashboardSummary }) {
  return heldNotices(summary).map((notice) => (
    <div key={notice.id} className="dr-notice" data-testid="earnings-held">
      <span>
        <b>
          <Money minor={notice.minor} /> {notice.title}
        </b>
        {notice.body}
      </span>
    </div>
  ));
}

function Tile({
  label,
  small,
  minor,
  children,
}: {
  label: string;
  small?: ReactNode;
  /** An amount, kept on one line: a long one is drawn smaller. */
  minor?: string;
  children?: ReactNode;
}) {
  const hidden = useAmountsHidden();
  // Hidden, its length would say how big it is.
  const long = minor && !hidden ? formatNaira(minor).length : 0;
  return (
    <div className="dr-card dr-tile">
      <dt>{label}</dt>
      <dd>
        <b style={long ? ({ '--len': long } as CSSProperties) : undefined}>
          {minor ? <Money minor={minor} /> : children}
        </b>
        {small && <small>{small}</small>}
      </dd>
    </div>
  );
}

function TilesWaiting() {
  return (
    <div className="dr-tiles">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="dr-card dr-tile dr-bones">
          <Bone height={18} width="70%" />
          <Bone height={26} width="90%" />
        </div>
      ))}
    </div>
  );
}

/** What supporters gave, the average, the fee, and the best one: Free's and Pro's. */
function FigureTiles({
  figures,
  best,
}: {
  figures: EarningsFigures;
  best: { label: string; value: string; minor: string | null };
}) {
  return (
    <dl className="dr-tiles" data-testid="earnings-tiles">
      <Tile label="Supporters gave" minor={figures.grossMinor} />
      <Tile label="Average tip" minor={figures.averageGrossMinor ?? undefined}>
        None yet
      </Tile>
      <Tile
        label={feeLabel(figures.grossMinor, figures.feesMinor)}
        minor={figures.feesMinor}
      />
      <Tile
        label={best.label}
        small={best.minor && <Money minor={best.minor} />}
      >
        {best.value}
      </Tile>
    </dl>
  );
}

/** Each source TipMe can tell apart, as a share of what was kept. */
function Sources({
  figures,
  failed,
}: {
  figures: EarningsFigures | null;
  failed: boolean;
}) {
  const rows = figures ? sourceShares(figures.sources) : [];
  return (
    <section className="dr-card" aria-labelledby="dr-sources">
      <div className="dr-card__top">
        <h2 id="dr-sources">Where tips came from</h2>
        <CardLink href="/dashboard/campaigns">Campaigns</CardLink>
      </div>
      {figures ? (
        rows.length > 0 ? (
          <ul className="dr-shares">
            {rows.map((row) => (
              <li key={row.key}>
                <span>
                  {row.label}
                  <b>{row.percent}%</b>
                </span>
                <i aria-hidden="true">
                  <i style={{ width: row.width }} />
                </i>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dr-quiet">Nothing in this range yet.</p>
        )
      ) : failed ? (
        <p className="dr-quiet" role="status">
          We couldn’t load this part. The rest is up to date.
        </p>
      ) : (
        <div className="dr-bones" role="status">
          <span className="sr-only">Loading where tips came from</span>
          <Bone height={34} />
          <Bone height={34} />
        </div>
      )}
    </section>
  );
}

const SeePro = () => (
  <Link className="dr-btn dr-btn--white dr-btn--small" href={PLAN_HREF}>
    See Pro
  </Link>
);

/** What Pro kept, or would have kept, from each tip's own recorded fee. */
function PlanCard({
  figures,
  unit,
}: {
  figures: EarningsFigures;
  unit: TrendUnit;
}) {
  const priceMinor = useProPriceMinor();
  const kept = figures.proKept;
  if (!kept) return null;
  const free = kept.basis === 'free';
  return (
    <section className="dr-card" data-testid="earnings-plan">
      <h2 className="dr-lead">
        {free ? 'On Pro you’d have kept ' : 'Pro kept '}
        <Money minor={kept.amountMinor} />
        {free ? ' more' : ' more for you'}
      </h2>
      <p className="dr-quiet">
        {free
          ? freeProLine(kept, priceMinor)
          : proKeptLine(kept, unit, priceMinor)}
      </p>
      {free && (
        <div className="dr-acts">
          <SeePro />
        </div>
      )}
    </section>
  );
}

const RANGES: [TrendUnit, string][] = [
  ['week', 'Weeks'],
  ['month', 'Months'],
  ['year', 'Years'],
];

function ProEarnings() {
  const { unit, setUnit, trend } = useEarningsTrend();
  const read = useEarningsFigures(unit);
  const hidden = useAmountsHidden();
  const [busy, setBusy] = useState(false);
  // An answer for another range is not this range's.
  const points = trend.data?.unit === unit ? trend.data.points : null;
  const figures = read.data?.unit === unit ? read.data : null;
  const chartFailed = !points && trend.error !== null;
  const figuresFailed = !figures && read.error !== null;
  const total = points
    ? trendTotal(points)
    : figures && { netMinor: figures.netMinor, tips: figures.tips };
  const best = points && bestTile(unit, points);
  const average = total && averageMinor(total.netMinor, total.tips);
  const retry = () => {
    if (busy) return;
    setBusy(true);
    void Promise.all([
      trend.reload(),
      ...(figuresFailed ? [read.reload()] : []),
    ]).finally(() => setBusy(false));
  };
  return (
    <>
      <section className="dr-card" aria-label="What you kept">
        <div
          className="dr-filters dr-filters--three"
          role="group"
          aria-label="Range"
        >
          {RANGES.map(([value, label]) => (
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
        {total ? (
          <>
            <p className="dr-total" data-testid="earnings-total">
              <Money minor={total.netMinor} />
            </p>
            <p className="dr-quiet" data-testid="earnings-from">
              {points
                ? earnedFrom(unit, points, total.tips)
                : `You kept this from ${tipCount(total.tips)}, after TipMe’s fee`}
            </p>
          </>
        ) : (
          !(chartFailed && figuresFailed) && (
            <div className="dr-bones dr-total-wait" role="status">
              <span className="sr-only">Loading your earnings</span>
              <Bone height={44} width="min(330px, 100%)" />
              <Bone height={24} width="60%" />
            </div>
          )
        )}
        {points ? (
          total !== null &&
          total.tips > 0 && (
            <Chart
              every={3}
              flat={hidden}
              words={chartWords(unit, points, hidden)}
              bars={trendBars(points, unit)}
            />
          )
        ) : chartFailed ? (
          <div className="dr-part-failed" role="alert">
            <p className="dr-quiet">
              {total
                ? 'We couldn’t load the chart.'
                : 'We couldn’t load this range.'}
            </p>
            <button
              type="button"
              className="dr-btn dr-btn--small"
              aria-busy={busy}
              onClick={retry}
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="dr-bones dr-chart-wait">
            <Bone height={110} />
          </div>
        )}
      </section>
      {figures ? (
        <FigureTiles
          figures={figures}
          best={
            best ?? { label: `Best ${unit}`, value: 'Not loaded', minor: null }
          }
        />
      ) : figuresFailed ? (
        total &&
        best && (
          // The figures can't be read: what the chart's own points say.
          <dl className="dr-tiles dr-tiles--three" data-testid="earnings-tiles">
            <Tile label="Tips">{total.tips.toLocaleString('en-NG')}</Tile>
            <Tile label="Average you kept" minor={average ?? undefined}>
              None yet
            </Tile>
            <Tile
              label={best.label}
              small={best.minor && <Money minor={best.minor} />}
            >
              {best.value}
            </Tile>
          </dl>
        )
      ) : (
        <TilesWaiting />
      )}
      <div className="dr-grid dr-earn">
        <div className="dr-col">
          <EarningsPeriodCard />
        </div>
        <div className="dr-col">
          <Sources figures={figures} failed={figuresFailed} />
          <LookBack pro />
          {figures && <PlanCard figures={figures} unit={unit} />}
        </div>
      </div>
    </>
  );
}

const LookBack = ({ pro }: { pro: boolean }) => (
  <section className="dr-card dr-lookback" aria-label="Look back">
    <LookBackRows pro={pro} />
  </section>
);

/** The Free view's example bars: never the person's own numbers. */
const EXAMPLE = [2, 3, 3, 4, 3, 5, 4, 6, 5, 7, 6, 8];

function FreeEarnings({ netMinor, tips }: { netMinor: string; tips: number }) {
  const read = useEarningsFigures('all');
  const figures = read.data?.unit === 'all' ? read.data : null;
  const failed = !figures && read.error !== null;
  return (
    <>
      <section className="dr-card" aria-label="What you kept">
        <p className="dr-total dr-total--first" data-testid="earnings-total">
          <Money minor={netMinor} />
        </p>
        <p className="dr-quiet" data-testid="earnings-from">
          You kept this from {tipCount(tips)}, all time, after TipMe’s fee
        </p>
      </section>
      {figures ? (
        <FigureTiles
          figures={figures}
          best={{
            label: 'Best month',
            value: figures.best ? monthYear(figures.best.from) : 'None yet',
            minor: figures.best?.netMinor ?? null,
          }}
        />
      ) : failed ? (
        <div className="dr-tiles" />
      ) : (
        <TilesWaiting />
      )}
      <div className="dr-grid dr-earn">
        <div className="dr-col">
          <section className="dr-card" aria-labelledby="dr-example">
            <div className="dr-card__top">
              <h2 id="dr-example">See how your tips grow</h2>
              <span className="dr-tag dr-tag--plain">Example</span>
            </div>
            <div className="dr-example">
              <Chart
                words="An example chart, not your tips"
                bars={EXAMPLE.map((value, index) => ({
                  key: String(index),
                  label: '',
                  scale: value / 8,
                  best: index === EXAMPLE.length - 1,
                }))}
              />
            </div>
            <p className="dr-quiet">
              With Pro you see 12 weeks or 12 months at a glance, and what
              changed.
            </p>
            {!figures?.proKept && (
              <div className="dr-acts">
                <SeePro />
              </div>
            )}
          </section>
          <Sources figures={figures} failed={failed} />
        </div>
        <div className="dr-col">
          {figures && <PlanCard figures={figures} unit="year" />}
          <LookBack pro={false} />
        </div>
      </div>
    </>
  );
}
