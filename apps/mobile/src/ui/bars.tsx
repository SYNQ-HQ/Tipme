import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';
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

/**
 * Bars to press, one for each stretch of time: the one picked is purple, and pressed again it is let go. Too
 * narrow for that (`picture`), they are one picture in words, and the one picked follows the finger.
 */
export function Bars({
  bars,
  picked,
  onPick,
  flat = false,
  picture,
}: {
  bars: readonly BarOf[];
  picked: string | null;
  onPick: (key: string | null) => void;
  /** Amounts are hidden, and a height would give them away: all alike. */
  flat?: boolean;
  picture?: string;
}) {
  const t = useTheme();
  // As many names as there is room for, counted from the last.
  const every = bars.length > 7 && !picture ? 2 : 1;
  const column = (bar: BarOf, i: number) => {
    const on = picked === null ? bar.best && !flat : picked === bar.key;
    return (
      <>
        <View
          testID="bar"
          style={[
            styles.bar,
            {
              height: flat ? STUMP * 2 : Math.max(STUMP, bar.scale * TALL),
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
      </>
    );
  };
  if (picture)
    return (
      <Followed bars={bars} picked={picked} onPick={onPick} words={picture}>
        {bars.map((bar, i) => (
          <View key={bar.key} style={[styles.share, styles.column]}>
            {column(bar, i)}
          </View>
        ))}
      </Followed>
    );
  return (
    <View style={styles.bars}>
      {bars.map((bar, i) => (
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
            {column(bar, i)}
          </Press>
        </View>
      ))}
    </View>
  );
}

/** The bar under the finger is the one picked, as it slides along them. Tapped again, it is let go. */
function Followed({
  bars,
  picked,
  onPick,
  words,
  children,
}: {
  bars: readonly BarOf[];
  picked: string | null;
  onPick: (key: string | null) => void;
  words: string;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(1);
  const again = useRef(false);
  const under = ({ nativeEvent }: GestureResponderEvent) => {
    const i = Math.floor((nativeEvent.locationX / width) * bars.length);
    return bars[Math.min(bars.length - 1, Math.max(0, i))]?.key ?? null;
  };
  // Only when it changes, not on every move of the finger.
  const pick = (key: string | null) => {
    if (key === picked) return;
    buzz.step();
    onPick(key);
  };
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={words}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width || 1)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(event) => {
        const key = under(event);
        again.current = key === picked;
        pick(key);
      }}
      onResponderMove={(event) => {
        const key = under(event);
        if (key !== picked) again.current = false;
        pick(key);
      }}
      onResponderRelease={() => {
        if (again.current) pick(null);
      }}
      style={styles.bars}
    >
      {/* Where the finger is, is counted from the edge of them all. */}
      <View style={styles.all} pointerEvents="none">
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 14 },
  all: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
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
