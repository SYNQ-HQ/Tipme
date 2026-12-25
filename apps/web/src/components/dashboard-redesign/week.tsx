'use client';
import { useParams, usePathname } from 'next/navigation';
import { useWeekReport } from '@/app/dashboard/reports/[week]/use-week-report';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { formatNaira } from '@/lib/demo-amount';
import { isoWeekRange } from '@/lib/iso-week';
import { bestDayName, isWeekReportPath } from '@/lib/poster-reports';
import { keptFrom, weekLook } from '@/lib/redesign-lookback';
import { Chart } from './chart';
import {
  AllTips,
  Fact,
  LookBackFailed,
  LookBackGone,
  LookBackStale,
  LookBackTop,
  LookBackWaiting,
} from './look-back-parts';
import { Bone, Money } from './parts';
import { ThankYouCard } from './thank-you-card';

const NAME = 'Your week';

/**
 * The redesigned weekly report (approved on the review board, 24 Dec 2026). Next keeps an earlier
 * route mounted but hidden (cacheComponents), so this draws nothing on any path but its own week's.
 */
export function RedesignWeek() {
  const { week } = useParams<{ week: string }>();
  const path = usePathname();
  if (!isWeekReportPath(path, week)) return null;
  return <Week key={week} week={week} />;
}

function Week({ week }: { week: string }) {
  const hidden = useAmountsHidden();
  const { profile, report, error, failedStatus, reload, notes } =
    useWeekReport(week);
  const range = isoWeekRange(week);
  // The week and the one before it, for the days and "10 the week before".
  const list = usePaidTipsIn(
    week,
    range ? { start: range.start - 7 * 86_400_000, end: range.end } : null,
  );
  const top = <LookBackTop name={NAME} when={range?.label} />;
  if (!report)
    return (
      <>
        {top}
        {!error ? (
          <LookBackWaiting name={NAME} />
        ) : !range || failedStatus === 404 || failedStatus === 400 ? (
          <LookBackGone
            title="We couldn’t find that week"
            words="The link may be old, or the week isn’t finished yet."
            href="/dashboard"
            action="Back to Home"
          />
        ) : (
          <LookBackFailed onRetry={reload} />
        )}
      </>
    );
  const look = weekLook(report, list);
  const live = profile.pageState === 'live' && !profile.suspended;
  const best = report.bestDay;
  return (
    <>
      {top}
      {error && <LookBackStale onRetry={reload} />}
      <div className="dr-two">
        <div className="dr-col">
          <section className="dr-card" aria-label="What you kept">
            {report.tipCount > 0 ? (
              <>
                <p
                  className="dr-total dr-total--first"
                  data-testid="week-total"
                >
                  <Money minor={report.totalNetMinor} />
                </p>
                <p className="dr-quiet">
                  {keptFrom(report.tipCount, look.change)}
                </p>
                {look.days ? (
                  <Chart
                    flat={hidden}
                    bars={look.days.map((day) => ({ ...day, key: day.label }))}
                    words={`What you kept each day. ${
                      hidden
                        ? 'Amounts hidden'
                        : look.days
                            .map(
                              (day) => `${day.label} ${formatNaira(day.minor)}`,
                            )
                            .join(', ')
                    }`}
                  />
                ) : look.why ? (
                  <p className="dr-small dr-facts__fine">{look.why}</p>
                ) : (
                  <div className="dr-bones dr-chart-wait">
                    <Bone height={110} />
                  </div>
                )}
                <dl className="dr-lookback__facts">
                  {best && (
                    <Fact label="Best day">
                      {bestDayName(best.date)}, <Money minor={best.netMinor} />
                    </Fact>
                  )}
                  <Fact label="Tips">{look.tips}</Fact>
                  <Fact label="Notes">
                    {report.notesCount.toLocaleString('en-NG')}
                  </Fact>
                </dl>
              </>
            ) : (
              <>
                <p className="dr-lead">A quiet week</p>
                <p className="dr-quiet">
                  {live
                    ? 'Your link is still live. Share it and next week looks different.'
                    : 'Your page is offline, so nobody could tip you.'}
                </p>
              </>
            )}
            {report.moments.length > 0 && (
              <ul className="dr-facts">
                {report.moments.map((moment) => (
                  <li key={moment.key}>{moment.title}</li>
                ))}
              </ul>
            )}
            {report.topSupporterLabel && (
              <div className="dr-own">
                <NavIcon name="lock" />
                <p>
                  <b>{report.topSupporterLabel} tips you most often</b>
                  Only you can see this. It never appears on anything you share.
                </p>
              </div>
            )}
          </section>
          {report.tipCount > 0 && <AllTips />}
        </div>
        <ThankYouCard
          count={report.tipCount}
          when="in one week"
          none="No tips that week"
          notes={notes}
          profile={profile}
          file={`tipme-week-${report.week}.png`}
          title="My week on TipMe"
        />
      </div>
    </>
  );
}
