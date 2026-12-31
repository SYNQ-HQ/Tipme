import { StyleSheet, View } from 'react-native';
import { formatNaira } from '@/lib/demo-amount';
import { Money, useSpoken } from '~/ui/money';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** One part of what was given: its name, how many gifts, how much, and a thin line beside the largest. */
export function ShareRow({
  name,
  gifts,
  totalMinor,
  width,
}: {
  name: string;
  gifts: string;
  totalMinor: string;
  width: string;
}) {
  const t = useTheme();
  const spoken = useSpoken();
  return (
    <View
      accessible
      accessibilityLabel={spoken(
        `${name}, ${formatNaira(totalMinor)}, ${gifts}`,
      )}
      style={styles.row}
    >
      <View style={styles.words}>
        <View style={styles.grow}>
          <Txt color={t.cardInk}>{name}</Txt>
          <Txt kind="small" color={t.cardQuiet}>
            {gifts}
          </Txt>
        </View>
        <Txt color={t.cardInk}>
          <Money minor={totalMinor} />
        </Txt>
      </View>
      <View style={[styles.filled, { width: width as `${number}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 60, paddingHorizontal: 16, paddingVertical: 10, gap: 6 },
  words: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1, minWidth: 0 },
  filled: { height: 4, borderRadius: 2, backgroundColor: BRAND.purple },
});
