import { useRef } from 'react';
import type { MonthlyRecapData } from '@tipme/contracts';
import { useMonthRecap } from '@/app/dashboard/reports/month/[month]/use-month-recap';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { PRO } from '@/lib/dashboard-nav';
import { dayRange, monthNameOf } from '@/lib/month-share';
import { weekdayBars } from '@/lib/poster-earnings';
import { monthOnly, monthRange } from '@/lib/poster-reports';
import { tipCount } from '@/lib/redesign-earnings';
import { barsOf, changeLine } from '~/earnings/look';
import { Kept, StretchCard } from '~/earnings/stretch';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone } from '~/ui/parts';
import { Button } from '~/ui/press';
import { LookBackPage } from './back';
import { NoThanks, ThankYous } from './thanks';

/** One finished month (Pro): its thank-yous to share, and under them what only its owner sees. */
export function Month({ month }: { month: string }) {
  // The hook can draw the website's card; the picture is this screen's.
  const noCard = useRef<HTMLCanvasElement>(null);
  const read = useMonthRecap(month, noCard);
  const { profile, pro, recap, failedStatus } = read;
  const known = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const name = monthOnly(month);
  return (
    <LookBackPage
      title="Your month"
      testID="month"
      read={pro ? { ...read, data: recap } : null}
      middle={!pro || recap?.tipCount === 0}
      gone={
        !known || failedStatus === 404
          ? {
              title: 'That month isn’t here',
              body: 'Months are made ready on the 1st, for the month before.',
            }
          : null
      }
    >
      {!pro ? (
        <Alone
          icon="cal"
          title="Your month comes with Pro"
          body="What you kept, your best week and a picture to share, made for you on the 1st."
        >
          <Button kind="purple" label="See Pro" href={PRO} />
        </Alone>
      ) : recap?.tipCount === 0 ? (
        <NoThanks title={`No tips in ${name}`} profile={profile} />
      ) : recap ? (
        <>
          <ThankYous
            count={recap.tipCount}
            when={`in ${name}`}
            profile={profile}
            file={`tipme-month-${recap.month}.png`}
          />
          <Own recap={recap} />
        </>
      ) : null}
    </LookBackPage>
  );
}

function Own({ recap }: { recap: MonthlyRecapData }) {
  const { month, bestWeek, averageMinor, bestDay, notes } = recap;
  const list = usePaidTipsIn(month, monthRange(month));
  const from = `${month}-01`;
  const before = new Date(Date.parse(`${from}T12:00:00Z`) - 86_400_000);
  const day =
    bestDay &&
    weekdayBars([0, 0, 0, 0, 0, 0, 0], bestDay).find((bar) => bar.best);
  const view = {
    period: 'month' as const,
    from,
    complete: true,
    netMinor: recap.totalNetMinor,
    tips: recap.tipCount,
  };
  return (
    <>
      <StretchCard name={monthNameOf(month)}>
        <Kept
          period="month"
          name={monthNameOf(month)}
          minor={recap.totalNetMinor}
          line={changeLine({
            ...view,
            previous: {
              from: `${before.toISOString().slice(0, 7)}-01`,
              netMinor: recap.previousNetMinor,
              // The recap carries no count of the month before: anything kept is something to measure against.
              tips: BigInt(recap.previousNetMinor) > 0n ? 1 : 0,
            },
          })}
          bars={barsOf(view, list, null)}
        />
      </StretchCard>
      <Section foot="Only you can see this.">
        <ValueRow label="Tips">
          {recap.tipCount.toLocaleString('en-NG')}
        </ValueRow>
        {bestWeek && (
          <ValueRow label="Best week">
            {`${dayRange(bestWeek.from, bestWeek.to).replace('–', ' to ')}, ${tipCount(bestWeek.tips)}`}
          </ValueRow>
        )}
        {averageMinor && (
          <ValueRow label="Average you kept">
            <Money minor={averageMinor} />
          </ValueRow>
        )}
        {bestDay && day && (
          <ValueRow label="Best day">
            {`${day.name}, ${bestDay.tips} of ${tipCount(recap.tipCount)}`}
          </ValueRow>
        )}
        {notes > 0 && (
          <ListRow
            title="Notes"
            value={notes.toLocaleString('en-NG')}
            href="/dashboard/tips?show=notes"
          />
        )}
      </Section>
    </>
  );
}
