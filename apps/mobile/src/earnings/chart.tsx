import { StyleSheet, View } from 'react-native';
import { BRAND, useTheme, useWide } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** The tallest bar, and the stump that stands for nothing. */
const TALL = 88;
const STUMP = 3;

export interface ChartBar {
  key: string;
  label: string;
  /** Share of the tallest, 0 to 1. */
  scale: number;
  best: boolean;
}

/**
 * A row of bars with its words for a screen reader. While amounts are hidden the bars lie flat: their
 * heights would give the amounts away. `every`: on a phone only each nth name shows, counted from the last.
 */
export function Chart({
  bars,
  words,
  flat = false,
  every = 1,
}: {
  bars: readonly ChartBar[];
  words: string;
  flat?: boolean;
  every?: number;
}) {
  const t = useTheme();
  const wide = useWide();
  const named = (index: number) =>
    wide || (bars.length - 1 - index) % every === 0;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={words}
      style={styles.chart}
    >
      {bars.map((bar, index) => {
        const best = bar.best && !flat;
        return (
          <View key={bar.key} style={styles.column}>
            <View
              style={[
                styles.bar,
                {
                  height: flat ? STUMP : Math.max(STUMP, bar.scale * TALL),
                  backgroundColor: best ? BRAND.pale : BRAND.purple,
                },
              ]}
            />
            <Txt
              kind="label"
              center
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              color={best ? t.cardInk : t.cardQuiet}
              // With some names left out, the rest may run under their neighbours' bars.
              style={
                every === 1 || wide
                  ? styles.short
                  : index === bars.length - 1
                    ? styles.last
                    : styles.long
              }
            >
              {named(index) ? bar.label : ''}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    minHeight: 118,
    marginTop: 12,
  },
  column: { flex: 1, alignItems: 'center', gap: 7 },
  bar: { alignSelf: 'stretch', borderRadius: 7, borderCurve: 'continuous' },
  long: { width: 72 },
  // The last one ends with its bar, inside the card.
  last: { width: 72, alignSelf: 'flex-end', textAlign: 'right' },
  short: { alignSelf: 'stretch' },
});
