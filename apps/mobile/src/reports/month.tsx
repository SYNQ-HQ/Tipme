import { useRef } from 'react';
import type { MonthlyRecapData } from '@tipme/contracts';
import { useMonthRecap } from '@/app/dashboard/reports/month/[month]/use-month-recap';
import {
  usePaidTipsIn,
  type RangeTips,
} from '@/components/dashboard/range-tips';
import { useNotesIn } from '@/components/dashboard/week-notes';
import { PRO } from '@/lib/dashboard-nav';
import { dayRange, monthNameOf } from '@/lib/month-share';
import { weekdayBars } from '@/lib/poster-earnings';
import { monthOnly, monthRange } from '@/lib/poster-reports';
import { tipCount } from '@/lib/redesign-earnings';
import { monthBars } from '@/lib/redesign-lookback';
import { Chart } from '~/earnings/chart';
import { CardQuiet, ChartTitle, Fact, Total } from '~/earnings/parts';
import { Money } from '~/ui/money';
import { Card, Columns, Empty, Stack } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { AllTips, FactList, NotYet, Quiet, Stale } from './parts';
import { ThankYouCard } from './thank-you-card';

const NAME = 'Your month';

/** One finished month (Pro): what was kept, week by week, and its thank-yous to share. */
export function Month({ month }: { month: string }) {
  // The hook can draw the website's card; the heart's picture is this screen's.
  const noCard = useRef<HTMLCanvasElement>(null);
  const read = useMonthRecap(month, noCard);
  const { profile, pro, recap, failedStatus } = read;
  const known = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  // Nothing is read for a Free account, which sees the way to Pro.
  const range = pro && known ? monthRange(month) : null;
  const list = usePaidTipsIn(month, range);
  const notes = useNotesIn(month, range);
  const name = monthOnly(month);
  const live = profile.pageState === 'live' && !profile.suspended;
  return (
    <Screen
      title={NAME}
      lead={known ? monthNameOf(month) : undefined}
      reads={pro ? [read] : undefined}
      testID="month"
    >
      {!pro ? (
        <Empty
          title="The monthly recap comes with Pro"
          body="Your best week, your best day and every note of the month, made for you on the 1st."
          action={{ label: 'See Pro', href: PRO }}
        />
      ) : !recap ? (
        <NotYet
          name={NAME}
          read={read}
          gone={
            !known || failedStatus === 404
              ? {
                  title: 'This month’s recap isn’t ready yet',
                  body: 'Recaps are made on the 1st, for the month before.',
                  label: 'See your earnings',
                  href: '/dashboard/earnings',
                }
              : null
          }
        />
      ) : (
        <>
          <Stale read={read} />
          <Columns>
            <Stack>
              <Card label="What you kept">
                {recap.tipCount > 0 ? (
                  <Kept recap={recap} name={name} list={list} />
                ) : (
                  <Quiet
                    title="A quiet month"
                    body={`No tips in ${name}.${live ? ' Share your link and this month looks different.' : ''}`}
                  />
                )}
              </Card>
              {recap.tipCount > 0 && <AllTips />}
            </Stack>
            <ThankYouCard
              count={recap.tipCount}
              when={`in ${name}`}
              none={`No tips in ${name}`}
              notes={notes}
              profile={profile}
              file={`tipme-month-${recap.month}.png`}
            />
          </Columns>
        </>
      )}
    </Screen>
  );
}

function Kept({
  recap,
  name,
  list,
}: {
  recap: MonthlyRecapData;
  name: string;
  list: RangeTips | null;
}) {
  const weeks = monthBars(recap, list);
  const day =
    recap.bestDay &&
    weekdayBars([0, 0, 0, 0, 0, 0, 0], recap.bestDay).find((bar) => bar.best);
  const { bestWeek, averageMinor, bestDay } = recap;
  return (
    <>
      <Total testID="month-total">
        <Money minor={recap.totalNetMinor} />
      </Total>
      <CardQuiet>
        {`You kept this from ${tipCount(recap.tipCount)}. `}
        {BigInt(recap.previousNetMinor) > 0n ? (
          <>
            The month before was <Money minor={recap.previousNetMinor} />.
          </>
        ) : (
          'Nothing the month before.'
        )}
      </CardQuiet>
      {weeks && (
        <>
          <ChartTitle>Tips week by week</ChartTitle>
          <Chart
            bars={weeks}
            words={`Tips week by week: ${weeks
              .map((week) => `${week.label} ${name} ${week.tips}`)
              .join(', ')}`}
          />
        </>
      )}
      <FactList>
        {bestWeek && (
          <Fact first label="Best week">
            {`${dayRange(bestWeek.from, bestWeek.to).replace('–', ' to ')}, ${tipCount(bestWeek.tips)}`}
          </Fact>
        )}
        {averageMinor && (
          <Fact first={!bestWeek} label="Average tip">
            <Money minor={averageMinor} />
          </Fact>
        )}
        {bestDay && day && (
          <Fact label="Best day">
            {`${day.name}, ${bestDay.tips} of ${tipCount(recap.tipCount)}`}
          </Fact>
        )}
        <Fact label="Notes">{recap.notes.toLocaleString('en-NG')}</Fact>
      </FactList>
    </>
  );
}
