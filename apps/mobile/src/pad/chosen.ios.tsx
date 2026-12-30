import { StyleSheet, View } from 'react-native';
import { Bar } from '~/ui/bar';
import { useWhiteClock } from '~/ui/clock';
import { Icon, type IconName } from '~/ui/icon';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** Beside a list, before anything in it is chosen. */
export function Chosen({ icon, words }: { icon: IconName; words: string }) {
  const t = useTheme();
  useWhiteClock(false);
  return (
    <View style={[styles.all, { backgroundColor: t.ground }]}>
      <Bar />
      <Icon name={icon} color={t.cardQuiet} size={44} />
      <Txt kind="lead" accessibilityRole="header">
        {words}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
});
