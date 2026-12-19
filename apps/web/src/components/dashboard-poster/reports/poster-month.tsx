'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useMonthRecap } from '@/app/dashboard/reports/month/[month]/use-month-recap';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { useNotesIn } from '@/components/dashboard/week-notes';
import { Amount, useAmountsHidden } from '../hidden-amount';
import { recapShareable } from '@/lib/month-share';
import { monthPosterCard, posterCardLabel } from '@/lib/poster-share-card';
import {
  bestWeekStamp,
  isMonthRecapPath,
  monthFromList,
  monthOnly,
  monthRange,
  monthSay,
  tipsWord,
} from '@/lib/poster-reports';
import { Chip } from '../chip';
import { GiantMoney } from '../giant-money';
import { NavIcon } from '../nav-icons';
import { Pill } from '../pill';
import { PosterSticker } from '../poster-sticker';
import { Stamp } from '../stamp';
import { ReportBars } from './report-bars';
import { ReportFacts } from './report-facts';
import { ReportRope, ReportTape } from './report-notes';
import { ShareCardSheet } from './share-card-sheet';

/**
 * The poster monthly recap behind the dashboard_poster switch: the reference's #/month on the ink
 * scene. Next keeps an earlier route mounted but hidden (cacheComponents), so this renders nothing
 * on any path but its own month's.
 */
export function PosterMonth() {
  const { month } = useParams<{ month: string }>();
  const path = usePathname();
  if (!isMonthRecapPath(path, month)) return null;
  return <MonthPoster month={month} />;
}

function MonthPoster({ month }: { month: string }) {
  const hidden = useAmountsHidden();
  const canvas = useRef<HTMLCanvasElement>(null);
  // The read, the total switch and the share are today's monthly recap's (use-month-recap.ts), with
  // the poster's 4:5 card and the total on unless switched off (owner, 13 Dec).
  const {
    profile,
    pro,
    recap,
    error,
    failedStatus,
    reload,
    showTotal,
    setShowTotal,
    share,
  } = useMonthRecap(month, canvas, { poster: true, hidden });
  const [sheet, setSheet] = useState(false);
  const name = monthOnly(month);
  // The month's paid tips (Week by week, the Best week amount) and its notes (the tape and the
  // rope), from the same tip list Tips reads; nothing is read for a Free account, which sees the gate.
  const range =
    pro && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? monthRange(month) : null;
  const list = usePaidTipsIn(month, range);
  const notes = useNotesIn(month, range);

  // The head every state shares: the coin sticker and the chip, then `rest`.
  const head = (rest: ReactNode, labelled = true) => (
    <section
      className="dpr-hd"
      aria-labelledby={labelled ? 'dpr-hi' : undefined}
    >
      <PosterSticker
        kind="coin"
        symbol="₦"
        style={{ top: '4%', right: '6%', '--sr': '-10deg' } as CSSProperties}
      />
      <div className="dp-rl">
        <Chip>Your {name} recap</Chip>
      </div>
      {rest}
    </section>
  );
  const page = (children: ReactNode, busy = false) => (
    <div className="dp dpr" aria-busy={busy || undefined}>
      {children}
    </div>
  );

  // Today's states, said on the poster: Pro only, not made yet (neutral), failed (Try again).
  if (!pro)
    return page(
      head(
        <div className="dp-failed">
          <h1 id="dpr-hi">The monthly recap is part of TipMe Pro</h1>
          <div className="dp-failed-acts">
            <Link className="dp-failed-link" href="/dashboard/earnings">
              See your earnings
            </Link>
          </div>
        </div>,
      ),
    );
  if (error === 'load' && !recap)
    return page(
      head(
        failedStatus === 404 ? (
          <div className="dp-failed">
            <h1 id="dpr-hi">This month’s recap isn’t ready yet</h1>
            <p>Recaps are made on the 1st for the month before.</p>
            <div className="dp-failed-acts">
              <Link className="dp-failed-link" href="/dashboard/earnings">
                See your earnings
              </Link>
            </div>
          </div>
        ) : (
          <div className="dp-failed">
            <h1 id="dpr-hi">We couldn’t load your recap</h1>
            <div className="dp-failed-acts">
              <Pill tone="white" onClick={() => void reload()}>
                Try again
              </Pill>
              <Link className="dp-failed-link" href="/dashboard/help">
                Tell us
              </Link>
            </div>
          </div>
        ),
      ),
    );
  if (!recap)
    return page(
      head(
        <p className="dp-sr" role="status">
          Loading your recap
        </p>,
        false,
      ),
      true,
    );

  const say = monthSay(recap);
  const fromList = monthFromList(recap, list);
  // The reference's amount and "16 Nov week" when the list matches the recap; its tips and dates
  // otherwise.
  const best = fromList.best
    ? {
        value: <Amount minor={fromList.best.minor} />,
        small: fromList.best.small,
      }
    : bestWeekStamp(recap.bestWeek);
  const facts = recapShareable(recap, profile, { showTotal: false });
  const label = posterCardLabel(monthPosterCard(recap, profile, { showTotal }));

  return page(
    <>
      {head(
        <>
          <h1 id="dpr-hi" className="dp-hi dp-rl">
            {name}, all of it.
          </h1>
          <div className="dp-rl" data-testid="month-total">
            <GiantMoney minor={recap.totalNetMinor} hidden={hidden} countUp />
          </div>
          <p className="dp-say dp-rl" data-testid="month-say">
            {say.lead}
            <em>{say.em}</em>.{' '}
            {say.previousMinor ? (
              <>
                <Amount minor={say.previousMinor} /> the month before.
              </>
            ) : (
              'Nothing the month before.'
            )}
          </p>
          <div className="dp-acts dp-rl">
            <button
              type="button"
              className="dp-pill dpr-pill-p"
              onClick={() => setSheet(true)}
            >
              <NavIcon name="share" />
              Share my month
            </button>
            <Link
              className="dp-pill dp-pill-outline"
              href="/dashboard/earnings"
            >
              See your earnings
            </Link>
          </div>
          <div className="dp-stamps dp-rv" data-testid="month-stamps">
            <Stamp
              label="Average tip"
              value={
                recap.averageMinor ? <Amount minor={recap.averageMinor} /> : '—'
              }
              change={{ text: tipsWord(recap.tipCount), tone: '' }}
            />
            <Stamp
              label="Best week"
              value={best.value}
              change={best.small ? { text: best.small, tone: '' } : undefined}
            />
            <Stamp
              label="Notes"
              value={recap.notes}
              change={{ text: 'from supporters', tone: '' }}
            />
          </div>
        </>,
      )}
      <ReportTape notes={notes} />
      {fromList.bars && (
        <div
          className="dpr-weeks dp-rv"
          data-testid="month-weeks"
          data-amounts={fromList.amounts}
        >
          <div className="dp-cardhead">
            <h2 className="dp-h2">Week by week</h2>
          </div>
          <ReportBars
            bars={fromList.bars}
            amounts={fromList.amounts}
            tall
            label={`What you kept each week of ${name}`}
          />
        </div>
      )}
      <ReportFacts
        facts={
          facts.bestDay
            ? [
                {
                  key: 'best-day',
                  text: `Most of your tips came on ${facts.bestDay}`,
                },
              ]
            : []
        }
        privateLine={null}
      />
      <ReportRope
        notes={notes}
        most={6}
        heading={
          <>
            The notes you <em>kept.</em>
          </>
        }
      />
      <ShareCardSheet
        open={sheet}
        onClose={() => setSheet(false)}
        kind="month"
        canvas={canvas}
        label={label}
        showTotal={showTotal}
        onShowTotal={setShowTotal}
        onShare={() => void share()}
        onDownload={() => void share({ download: true })}
      />
    </>,
  );
}
