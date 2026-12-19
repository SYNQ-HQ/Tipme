'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useWeekReport } from '@/app/dashboard/reports/[week]/use-week-report';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { Amount, totalOnCard, useAmountsHidden } from '../hidden-amount';
import { isoWeekRange } from '@/lib/iso-week';
import { posterCardLabel, weekPosterCard } from '@/lib/poster-share-card';
import {
  bestDayName,
  isWeekReportPath,
  weekFromList,
  weekChange,
  weekChip,
  weekHeadline,
  weekSay,
} from '@/lib/poster-reports';
import { Chip } from '../chip';
import { GiantMoney } from '../giant-money';
import { LowerIcon } from '../lower/icons';
import { NavIcon } from '../nav-icons';
import { PosterSticker } from '../poster-sticker';
import { Stamp } from '../stamp';
import { ReportBars } from './report-bars';
import { ReportFacts } from './report-facts';
import { ReportRope, ReportTape } from './report-notes';
import { ShareCardSheet } from './share-card-sheet';

/**
 * The poster weekly report behind the dashboard_poster switch: the reference's #/week on the purple
 * scene. Next keeps an earlier route mounted but hidden (cacheComponents), so this renders nothing
 * on any path but its own week's.
 */
export function PosterWeek() {
  const { week } = useParams<{ week: string }>();
  const path = usePathname();
  if (!isWeekReportPath(path, week)) return null;
  return <WeekPoster week={week} />;
}

function WeekPoster({ week }: { week: string }) {
  const hidden = useAmountsHidden();
  // The reads and the share are today's weekly report's (use-week-report.ts).
  const { profile, report, error, notes, drawPoster, share } =
    useWeekReport(week);
  const [sheet, setSheet] = useState(false);
  // The reference's default: the total is on the card until it is switched off. With Hide balance
  // on it starts off (re-review I-B); switching it on is the person's own choice.
  const [picked, setShowTotal] = useState<boolean | null>(null);
  const showTotal = totalOnCard(picked, hidden, true);
  const canvas = useRef<HTMLCanvasElement>(null);
  // The week and the one before, from the paged paid-tip list: the Day by day bars and "N the week
  // before" (weekFromList keeps the stored report the truth for every amount).
  const range = isoWeekRange(week);
  const list = usePaidTipsIn(
    week,
    range ? { start: range.start - 7 * 86_400_000, end: range.end } : null,
  );
  // The preview is the shared 4:5 card (owner, 13 Dec), drawn at half size.
  useEffect(() => {
    if (canvas.current) void drawPoster(canvas.current, showTotal, 540);
  }, [drawPoster, showTotal]);

  const chip = weekChip(week);
  const sticker = (
    <PosterSticker
      kind="heart"
      style={{ top: '4%', right: '6%', '--sr': '12deg' } as CSSProperties}
    />
  );

  if (error === 'load' && !report)
    return (
      <div className="dp dpr">
        <section className="dpr-hd" aria-labelledby="dpr-hi">
          {sticker}
          <div className="dp-rl">
            <Chip>{chip}</Chip>
          </div>
          <div className="dp-failed">
            <h1 id="dpr-hi">We couldn’t find that week</h1>
            <div className="dp-failed-acts">
              <Link className="dp-failed-link" href="/dashboard">
                Back to your dashboard
              </Link>
            </div>
          </div>
        </section>
      </div>
    );

  if (!report)
    return (
      <div className="dp dpr" aria-busy="true">
        <section className="dpr-hd">
          {sticker}
          <div className="dp-rl">
            <Chip>{chip}</Chip>
          </div>
          <p className="dp-sr" role="status">
            Loading your week
          </p>
        </section>
      </div>
    );

  const say = weekSay({
    tipCount: report.tipCount,
    notesCount: report.notesCount,
    bestDay: report.bestDay,
    live: profile.pageState === 'live',
  });
  const fromList = weekFromList(report, list);
  const change = fromList.prevLine
    ? { text: fromList.prevLine, tone: '' }
    : weekChange(report.changePct);
  const label = posterCardLabel(weekPosterCard(report, profile, { showTotal }));

  return (
    <div className="dp dpr">
      <section className="dpr-hd" aria-labelledby="dpr-hi">
        {sticker}
        <div className="dp-rl">
          <Chip>{chip}</Chip>
        </div>
        <h1 id="dpr-hi" className="dp-hi dp-rl">
          {weekHeadline(report.tipCount)}
        </h1>
        <div className="dp-rl" data-testid="week-total">
          <GiantMoney minor={report.totalNetMinor} hidden={hidden} countUp />
        </div>
        {say && (
          <p className="dp-say dp-rl" data-testid="week-say">
            {say.lead}
            <em>{say.em}</em>
            {say.tail}
          </p>
        )}
        <div className="dp-acts dp-rl">
          <button
            type="button"
            className="dp-pill dp-pill-white"
            onClick={() => setSheet(true)}
          >
            <NavIcon name="share" />
            Share my week
          </button>
          <Link className="dp-pill dp-pill-black" href="/dashboard/tips">
            <NavIcon name="tips" />
            See all tips
          </Link>
        </div>
        <div className="dp-stamps dp-rv" data-testid="week-stamps">
          <Stamp label="Tips" value={report.tipCount} change={change} />
          <Stamp
            label="Notes"
            value={report.notesCount}
            change={{ text: 'from supporters', tone: '' }}
          />
          <Stamp
            label="Best day"
            value={
              report.bestDay ? <Amount minor={report.bestDay.netMinor} /> : '—'
            }
            change={{
              text: report.bestDay ? bestDayName(report.bestDay.date) : '—',
              tone: '',
            }}
          />
        </div>
      </section>
      <ReportTape notes={notes} />
      {error === 'refresh' && (
        <p className="dpr-hint" role="status">
          Couldn’t refresh
        </p>
      )}
      {fromList.bars && (
        <div
          className="dp-block dpr-days dp-rv"
          data-testid="week-days"
          data-amounts={fromList.amounts}
        >
          <div className="dp-cardhead">
            <h2 className="dp-h2">Day by day</h2>
            <Link href="/dashboard/earnings">
              Earnings
              <LowerIcon name="chev" />
            </Link>
          </div>
          <ReportBars
            bars={fromList.bars}
            amounts={fromList.amounts}
            label="What you kept each day last week"
          />
        </div>
      )}
      <ReportFacts
        facts={report.moments.map((moment) => ({
          key: moment.key,
          text: `✳ ${moment.title}`,
        }))}
        privateLine={
          report.topSupporterLabel
            ? `Most frequent supporter: ${report.topSupporterLabel}`
            : null
        }
      />
      <ReportRope
        notes={notes}
        most={8}
        heading={
          <>
            What they <em>said.</em>
          </>
        }
      />
      <ShareCardSheet
        open={sheet}
        onClose={() => setSheet(false)}
        kind="week"
        canvas={canvas}
        label={label}
        showTotal={showTotal}
        onShowTotal={setShowTotal}
        onShare={() => void share({ showTotal, poster: true })}
        onDownload={() =>
          void share({ showTotal, download: true, poster: true })
        }
      />
    </div>
  );
}
