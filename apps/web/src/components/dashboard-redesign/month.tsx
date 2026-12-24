'use client';
import { useParams, usePathname } from 'next/navigation';
import { useRef } from 'react';
import { useMonthRecap } from '@/app/dashboard/reports/month/[month]/use-month-recap';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { useNotesIn } from '@/components/dashboard/week-notes';
import { dayRange, monthNameOf } from '@/lib/month-share';
import { weekdayBars } from '@/lib/poster-earnings';
import { isMonthRecapPath, monthOnly, monthRange } from '@/lib/poster-reports';
import { PLAN_HREF } from '@/lib/pro-buy';
import { tipCount } from '@/lib/redesign-earnings';
import { monthBars } from '@/lib/redesign-lookback';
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
import { Money } from './parts';
import { ThankYouCard } from './thank-you-card';

const NAME = 'Your month';

/** The redesigned monthly recap (approved on the review board, 24 Dec 2026), as RedesignWeek. */
export function RedesignMonth() {
  const { month } = useParams<{ month: string }>();
  const path = usePathname();
  if (!isMonthRecapPath(path, month)) return null;
  return <Month key={month} month={month} />;
}

function Month({ month }: { month: string }) {
  // No card is drawn here: the heart's picture has its own (thank-you-picture.ts).
  const noCard = useRef<HTMLCanvasElement>(null);
  const { profile, pro, recap, error, failedStatus, reload } = useMonthRecap(
    month,
    noCard,
  );
  const known = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  // Nothing is read for a Free account, which sees the way to Pro.
  const range = pro && known ? monthRange(month) : null;
  const list = usePaidTipsIn(month, range);
  const notes = useNotesIn(month, range);
  const top = (
    <LookBackTop name={NAME} when={known ? monthNameOf(month) : undefined} />
  );
  if (!pro)
    return (
      <>
        {top}
        <LookBackGone
          title="The monthly recap comes with Pro"
          words="Your best week, your best day and every note of the month, made for you on the 1st."
          href={PLAN_HREF}
          action="See Pro"
        />
      </>
    );
  if (!recap)
    return (
      <>
        {top}
        {!error ? (
          <LookBackWaiting name={NAME} />
        ) : !known || failedStatus === 404 ? (
          <LookBackGone
            title="This month’s recap isn’t ready yet"
            words="Recaps are made on the 1st, for the month before."
            href="/dashboard/earnings"
            action="See your earnings"
          />
        ) : (
          <LookBackFailed onRetry={reload} />
        )}
      </>
    );
  const name = monthOnly(month);
  const live = profile.pageState === 'live' && !profile.suspended;
  const weeks = monthBars(recap, list);
  const day =
    recap.bestDay &&
    weekdayBars([0, 0, 0, 0, 0, 0, 0], recap.bestDay).find((bar) => bar.best);
  return (
    <>
      {top}
      {error && <LookBackStale onRetry={reload} />}
      <div className="dr-two">
        <div className="dr-col">
          <section className="dr-card" aria-label="What you kept">
            {recap.tipCount > 0 ? (
              <>
                <p
                  className="dr-total dr-total--first"
                  data-testid="month-total"
                >
                  <Money minor={recap.totalNetMinor} />
                </p>
                <p className="dr-quiet">
                  You kept this from {tipCount(recap.tipCount)}.{' '}
                  {BigInt(recap.previousNetMinor) > BigInt(0) ? (
                    <>
                      The month before was{' '}
                      <Money minor={recap.previousNetMinor} />.
                    </>
                  ) : (
                    'Nothing the month before.'
                  )}
                </p>
                {weeks && (
                  <>
                    <h2 className="dr-chart-title">Tips week by week</h2>
                    <Chart
                      bars={weeks}
                      words={`Tips week by week: ${weeks
                        .map((week) => `${week.label} ${name} ${week.tips}`)
                        .join(', ')}`}
                    />
                  </>
                )}
                <dl className="dr-lookback__facts">
                  {recap.bestWeek && (
                    <Fact label="Best week">
                      {dayRange(recap.bestWeek.from, recap.bestWeek.to).replace(
                        '–',
                        ' to ',
                      )}
                      , {tipCount(recap.bestWeek.tips)}
                    </Fact>
                  )}
                  {recap.averageMinor && (
                    <Fact label="Average tip">
                      <Money minor={recap.averageMinor} />
                    </Fact>
                  )}
                  {recap.bestDay && day && (
                    <Fact label="Best day">
                      {day.name}, {recap.bestDay.tips} of{' '}
                      {tipCount(recap.tipCount)}
                    </Fact>
                  )}
                  <Fact label="Notes">
                    {recap.notes.toLocaleString('en-NG')}
                  </Fact>
                </dl>
              </>
            ) : (
              <>
                <p className="dr-lead">A quiet month</p>
                <p className="dr-quiet">
                  No tips in {name}.{' '}
                  {live && 'Share your link and this month looks different.'}
                </p>
              </>
            )}
          </section>
          {recap.tipCount > 0 && <AllTips />}
        </div>
        <ThankYouCard
          count={recap.tipCount}
          when={`in ${name}`}
          none={`No tips in ${name}`}
          notes={notes}
          profile={profile}
          file={`tipme-month-${recap.month}.png`}
          title="My month on TipMe"
        />
      </div>
    </>
  );
}
