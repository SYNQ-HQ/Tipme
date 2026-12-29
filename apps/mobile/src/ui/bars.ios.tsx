import { StyleSheet, View } from 'react-native';
import { buzz, Press } from './press';
import { BRAND, useTheme } from './theme';
import { Txt } from './type';

/** The tallest bar, and the stump that stands for nothing. */
const TALL = 96;
const STUMP = 3;

export interface BarOf {
  key: string;
  /** Under it, short: "16 Nov". */
  label: string;
  /** Share of the tallest, 0 to 1. */
  scale: number;
  /** The one that stands out while none is picked. */
  best: boolean;
  /** What a screen reader hears: "Week of 16 Nov, 4 tips". */
  words: string;
}

/** Bars to press, one for each stretch of time: the one picked is purple, and pressed again it is let go. */
export function Bars({
  bars,
  picked,
  onPick,
}: {
  bars: readonly BarOf[];
  picked: string | null;
  onPick: (key: string | null) => void;
}) {
  const t = useTheme();
  // As many names as there is room for, counted from the last.
  const every = bars.length > 7 ? 2 : 1;
  return (
    <View style={styles.bars}>
      {bars.map((bar, i) => {
        const on = picked === null ? bar.best : picked === bar.key;
        return (
          <View key={bar.key} style={styles.share}>
            <Press
              accessibilityLabel={bar.words}
              accessibilityState={{ selected: picked === bar.key }}
              onPress={() => {
                buzz.step();
                onPick(picked === bar.key ? null : bar.key);
              }}
              style={styles.column}
            >
              <View
                style={[
                  styles.bar,
                  {
                    height: Math.max(STUMP, bar.scale * TALL),
                    backgroundColor: on
                      ? BRAND.purple
                      : t.dark
                        ? '#5a4a86'
                        : BRAND.lilac,
                  },
                ]}
              />
              <Txt
                kind="tiny"
                weight={on ? 600 : undefined}
                color={on ? t.cardInk : t.cardQuiet}
                center
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={styles.name}
              >
                {(bars.length - 1 - i) % every === 0 ? bar.label : ''}
              </Txt>
            </Press>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 14 },
  share: { flex: 1, minWidth: 0 },
  column: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    minHeight: TALL + 24,
  },
  bar: { alignSelf: 'stretch', borderRadius: 6, borderCurve: 'continuous' },
  // Wider than its bar: a date runs under the bars beside it.
  name: { width: 60, marginHorizontal: -30 },
});
