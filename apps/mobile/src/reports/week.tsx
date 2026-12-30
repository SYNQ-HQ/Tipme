import { useWeekReport } from '@/app/dashboard/reports/[week]/use-week-report';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { isoWeekRange } from '@/lib/iso-week';
import { bestDayName, lagosDate } from '@/lib/poster-reports';
import { weekLook } from '@/lib/redesign-lookback';
import { barsOf } from '~/earnings/look';
import { Kept, StretchCard } from '~/earnings/stretch';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Face } from '~/ui/parts';
import { LookBackPage } from './back';
import { NoThanks, ThankYous } from './thanks';

const WEEK = 7 * 86_400_000;

/** One finished week: its thank-yous to share, and under them what only its owner sees. */
export function Week({ week }: { week: string }) {
  const read = useWeekReport(week);
  const { profile, report, failedStatus } = read;
  const range = isoWeekRange(week);
  // The week and the one before it, for the days and "3 the week before".
  const list = usePaidTipsIn(
    week,
    range ? { start: range.start - WEEK, end: range.end } : null,
  );
  const missing = !range || failedStatus === 404 || failedStatus === 400;
  const look = report && weekLook(report, list);
  const often = report?.topSupporterLabel;
  return (
    <LookBackPage
      title="Your week"
      testID="week"
      read={{ ...read, data: report }}
      middle={report?.tipCount === 0}
      gone={
        missing
          ? {
              title: 'That week isn’t here',
              body: 'The link may be old, or the week isn’t over yet.',
            }
          : null
      }
    >
      {report && report.tipCount === 0 && (
        <NoThanks title="No tips that week" profile={profile} />
      )}
      {report && look && range && report.tipCount > 0 && (
        <>
          <ThankYous
            count={report.tipCount}
            when="in one week"
            profile={profile}
            file={`tipme-week-${report.week}.png`}
          />
          <StretchCard name={range.label}>
            <Kept
              period="week"
              name={range.label}
              minor={report.totalNetMinor}
              line={look.change}
              bars={barsOf(
                {
                  period: 'week',
                  from: lagosDate(new Date(range.start).toISOString()),
                  complete: true,
                  netMinor: report.totalNetMinor,
                  tips: report.tipCount,
                },
                list,
                null,
              )}
            />
          </StretchCard>
          <Section foot="Only you can see this.">
            <ValueRow label="Tips">{look.tips}</ValueRow>
            {report.bestDay && (
              <ValueRow label="Best day">
                {bestDayName(report.bestDay.date)}
              </ValueRow>
            )}
            {report.notesCount > 0 && (
              <ListRow
                title="Notes"
                value={report.notesCount.toLocaleString('en-NG')}
                href="/dashboard/tips?show=notes"
              />
            )}
            {report.moments.map((moment) => (
              <ListRow key={moment.title} title={moment.title} />
            ))}
            {often && (
              <ListRow
                before={<Face name={often} />}
                title={`${often} tips you most often`}
              />
            )}
          </Section>
        </>
      )}
    </LookBackPage>
  );
}
