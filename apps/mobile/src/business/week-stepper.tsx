import { StyleSheet, View } from 'react-native';
import { currentWeek, stepWeek, weekText } from '@/lib/business/insights-api';
import { buzz } from '~/ui/press';
import { StepArrow } from '~/ui/step-arrow';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** One week at a time: which one it is, and the way to the one before or after it. */
export function WeekStepper({
  week,
  onWeek,
}: {
  week: string;
  onWeek: (week: string) => void;
}) {
  const t = useTheme();
  const latest = week >= currentWeek();
  const step = (by: 1 | -1) => {
    buzz.step();
    onWeek(stepWeek(week, by));
  };
  return (
    <View style={styles.stepper}>
      <StepArrow label="Earlier" onPress={() => step(-1)} />
      <Txt
        weight={600}
        color={t.cardInk}
        center
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        style={styles.when}
      >
        {latest ? 'This week' : weekText(week)}
      </Txt>
      <StepArrow label="Later" onPress={latest ? null : () => step(1)} />
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center' },
  when: { flex: 1 },
});
