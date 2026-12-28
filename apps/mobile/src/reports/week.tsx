import { StyleSheet, View } from 'react-native';
import { useWeekReport } from '@/app/dashboard/reports/[week]/use-week-report';
import { usePaidTipsIn } from '@/components/dashboard/range-tips';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { isoWeekRange } from '@/lib/iso-week';
import { bestDayName } from '@/lib/poster-reports';
import { keptFrom, weekLook } from '@/lib/redesign-lookback';
import { Chart } from '~/earnings/chart';
import { CardQuiet, Fact, Facts, Total } from '~/earnings/parts';
import { Icon } from '~/ui/icon';
import { Money } from '~/ui/money';
import { Bones, Card, Columns, Stack } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { AllTips, FactList, NotYet, Quiet, Stale } from './parts';
import { ThankYouCard } from './thank-you-card';

const NAME = 'Your week';
const WEEK = 7 * 86_400_000;

/** One finished week: what was kept, day by day, and its thank-yous to share. */
export function Week({ week }: { week: string }) {
  const read = useWeekReport(week);
  const { profile, report, failedStatus, notes } = read;
  const range = isoWeekRange(week);
  // The week and the one before it, for the days and "10 the week before".
  const list = usePaidTipsIn(
    week,
    range ? { start: range.start - WEEK, end: range.end } : null,
  );
  const missing = !range || failedStatus === 404 || failedStatus === 400;
  return (
    <Screen title={NAME} lead={range?.label} reads={[read]} testID="week">
      {!report ? (
        <NotYet
          name={NAME}
          read={read}
          gone={
            missing
              ? {
                  title: 'We couldn’t find that week',
                  body: 'The link may be old, or the week isn’t finished yet.',
                  label: 'Back to Home',
                  href: '/dashboard',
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
                {report.tipCount > 0 ? (
                  <Kept report={report} look={weekLook(report, list)} />
                ) : (
                  <Quiet
                    title="A quiet week"
                    body={
                      profile.pageState === 'live' && !profile.suspended
                        ? 'Your link is still live. Share it and next week looks different.'
                        : 'Your page is offline, so nobody could tip you.'
                    }
                  />
                )}
                {report.moments.length > 0 && (
                  <Facts>{report.moments.map((moment) => moment.title)}</Facts>
                )}
                {report.topSupporterLabel && (
                  <MostOften who={report.topSupporterLabel} />
                )}
              </Card>
              {report.tipCount > 0 && <AllTips />}
            </Stack>
            <ThankYouCard
              count={report.tipCount}
              when="in one week"
              none="No tips that week"
              notes={notes}
              profile={profile}
              file={`tipme-week-${report.week}.png`}
            />
          </Columns>
        </>
      )}
    </Screen>
  );
}

function Kept({
  report,
  look,
}: {
  report: NonNullable<ReturnType<typeof useWeekReport>['report']>;
  look: ReturnType<typeof weekLook>;
}) {
  const hidden = useAmountsHidden();
  const best = report.bestDay;
  return (
    <>
      <Total testID="week-total">
        <Money minor={report.totalNetMinor} />
      </Total>
      <CardQuiet>{keptFrom(report.tipCount, look.change)}</CardQuiet>
      {look.days ? (
        <Chart
          flat={hidden}
          bars={look.days.map((day) => ({ ...day, key: day.label }))}
          words={`What you kept each day. ${
            hidden
              ? 'Amounts hidden'
              : look.days
                  .map((day) => `${day.label} ${formatNaira(day.minor)}`)
                  .join(', ')
          }`}
        />
      ) : look.why ? (
        <CardQuiet small>{look.why}</CardQuiet>
      ) : (
        <View style={styles.wait}>
          <Bones label="Loading the days" heights={[110]} />
        </View>
      )}
      <FactList>
        {best && (
          <Fact first label="Best day">
            {bestDayName(best.date)}, <Money minor={best.netMinor} />
          </Fact>
        )}
        <Fact first={!best} label="Tips">
          {look.tips}
        </Fact>
        <Fact label="Notes">{report.notesCount.toLocaleString('en-NG')}</Fact>
      </FactList>
    </>
  );
}

function MostOften({ who }: { who: string }) {
  const t = useTheme();
  return (
    <View accessible style={styles.own}>
      <Icon name="lock" color={t.cardInk} />
      <View style={styles.grow}>
        <Txt kind="strong" color={t.cardInk}>
          {`${who} tips you most often`}
        </Txt>
        <Txt kind="small" color={t.cardInk}>
          Only you can see this. It never appears on anything you share.
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wait: { marginTop: 12 },
  own: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderCurve: 'continuous',
    backgroundColor: '#ffffff14',
  },
  grow: { flex: 1 },
});
