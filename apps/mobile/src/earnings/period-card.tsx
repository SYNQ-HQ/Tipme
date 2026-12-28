import { StyleSheet, View } from 'react-native';
import type { EarningsPeriod, EarningsPeriodView } from '@tipme/contracts';
import type { useEarningsPeriod } from '@/app/dashboard/earnings/use-earnings';
import { periodTitle, tipsWord, weekdayBars } from '@/lib/poster-earnings';
import {
  FACTS_FROM,
  periodChange,
  periodFacts,
  periodShown,
  whenBefore,
} from '@/lib/redesign-earnings';
import { Icon } from '~/ui/icon';
import { Money, Sentence } from '~/ui/money';
import { Bones, Card, Chips, Row } from '~/ui/parts';
import { Press } from '~/ui/press';
import { TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useReadOut } from '~/withdraw/parts';
import { Chart } from './chart';
import { CardQuiet, ChartTitle, Fact, Facts, PartFailed } from './parts';

const PERIODS: { id: EarningsPeriod; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

/** One week, month or year (Pro), stepped earlier and later. */
export function PeriodCard({
  period,
  at,
  choose,
  panel,
  view: read,
  step,
}: ReturnType<typeof useEarningsPeriod>) {
  const t = useTheme();
  // While the next one is read, or can't be, the last one never stands under its name.
  const view = read && periodShown(read, period, at) ? read : null;
  const failed = !view && panel.error !== null;
  const title = view
    ? `${periodTitle(view)}${view.complete ? '' : ' so far'}`
    : failed
      ? 'Not loaded'
      : 'Loading';
  useReadOut(at !== null && view ? title : '');
  return (
    <Card>
      <Chips
        fill
        label="Period"
        options={PERIODS}
        value={period}
        onChange={choose}
      />
      <View style={styles.stepper}>
        <Stepper
          label="Earlier"
          off={!view?.hasEarlier}
          onPress={() => step(-1)}
        />
        <Txt
          kind="card"
          color={t.cardInk}
          center
          accessibilityRole="header"
          style={styles.title}
        >
          {title}
        </Txt>
        <Stepper label="Later" off={!view?.complete} onPress={() => step(1)} />
      </View>
      {view ? (
        <Period view={view} />
      ) : failed ? (
        <PartFailed
          words="We couldn’t load this period."
          onRetry={panel.reload}
        />
      ) : (
        <Bones label="Loading this period" heights={[44, 44, 44, 90]} />
      )}
    </Card>
  );
}

function Stepper({
  label,
  off,
  onPress,
}: {
  label: 'Earlier' | 'Later';
  off: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={onPress}
      style={[
        styles.step,
        label === 'Earlier' ? styles.back : null,
        off ? styles.off : null,
      ]}
    >
      <Icon name="chev" color={t.cardInk} size={18} />
    </Press>
  );
}

function Period({ view }: { view: EarningsPeriodView }) {
  const change = periodChange(view);
  const { facts, optIn, more } = periodFacts(view);
  const bars = weekdayBars(view.byWeekday, view.bestDay);
  const best = bars.find((bar) => bar.best);
  return (
    <>
      <View testID="earnings-period">
        <Fact
          first
          label="You kept"
          small={change && <Sentence text={change} />}
        >
          <Money minor={view.netMinor} />
        </Fact>
        <Fact
          label="Tips"
          small={`${view.previous.tips.toLocaleString('en-NG')} ${whenBefore(view)}`}
        >
          {view.tips.toLocaleString('en-NG')}
        </Fact>
        <Fact label="Average tip" small="After TipMe’s fee">
          {view.averageMinor ? <Money minor={view.averageMinor} /> : 'None yet'}
        </Fact>
        <Fact
          label="Best day"
          small={
            view.bestDay && `${view.bestDay.tips} of ${tipsWord(view.tips)}`
          }
        >
          {best ? best.name : 'Not enough tips yet'}
        </Fact>
      </View>
      {view.tips > 0 && (
        <>
          <ChartTitle>By day of the week</ChartTitle>
          <Chart
            words={`Tips by day of the week: ${bars.map((bar) => `${bar.name} ${bar.text}`).join(', ')}`}
            bars={bars.map((bar) => ({ ...bar, key: bar.name }))}
          />
        </>
      )}
      {facts.length > 0 && (
        <Facts>
          {facts.map((fact) => (
            <Sentence key={fact} text={fact} />
          ))}
        </Facts>
      )}
      {optIn && (
        <CardQuiet small>
          Counts only supporters who chose to be recognised, so the real number
          may be higher.
        </CardQuiet>
      )}
      {more && (
        <CardQuiet small>
          {`More facts show once there are ${FACTS_FROM} tips in the period.`}
        </CardQuiet>
      )}
      {view.period === 'month' && view.complete && (
        <View style={styles.recap}>
          <Row
            title={`See your ${periodTitle(view).split(' ')[0]} recap`}
            href={`/dashboard/reports/month/${view.from.slice(0, 7)}`}
          />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    marginBottom: 4,
  },
  title: { flex: 1 },
  step: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff1c',
  },
  back: { transform: [{ scaleX: -1 }] },
  off: { opacity: 0.35 },
  recap: { marginTop: 12 },
});
