import { StyleSheet, View } from 'react-native';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** One part of a whole: what it is, how much of it, and a thin line as long as that. */
export function ShareOf({
  label,
  percent,
  width,
}: {
  label: string;
  percent: number;
  width: string;
}) {
  const t = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${percent}%`}
      style={styles.row}
    >
      <View style={styles.words}>
        <Txt color={t.cardInk} style={styles.grow}>
          {label}
        </Txt>
        <Txt color={t.cardQuiet}>{`${percent}%`}</Txt>
      </View>
      <View style={[styles.track, { backgroundColor: t.tile }]}>
        <View style={[styles.filled, { width: width as `${number}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 60, paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  words: { flexDirection: 'row', gap: 12 },
  grow: { flex: 1 },
  track: { height: 5, borderRadius: 3, overflow: 'hidden' },
  filled: { height: 5, borderRadius: 3, backgroundColor: BRAND.purple },
});
