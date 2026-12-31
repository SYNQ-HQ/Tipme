import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import type { DashboardSummary } from '@tipme/contracts';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { dayBars } from '@/lib/poster-home-lower';
import { Money } from '~/ui/money';
import { buzz } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** The tallest bar; the shortest is still something to press. */
const TALL = 76;
const LEAST = 6;
/** Android's stand flat on their day. */
const FOOT =
  Platform.OS === 'android'
    ? {
        borderTopLeftRadius: 99,
        borderTopRightRadius: 99,
        borderBottomLeftRadius: 4,
        borderBottomRightRadius: 4,
      }
    : { borderRadius: 7 };

/** What was kept since Monday, and each of the last seven days: pressing one shows it, again puts it back. */
export function Week({
  summary,
  now,
}: {
  summary: DashboardSummary;
  now: Date;
}) {
  const t = useTheme();
  const hidden = useAmountsHidden();
  const [picked, setPicked] = useState<string | null>(null);
  const bars = dayBars(summary.last7Days, now);
  const android = Platform.OS === 'android';
  const onto = android ? t.main : BRAND.purple;
  const off = android ? t.face : t.dark ? '#5a3f94' : BRAND.lilac;
  const day = bars.find((bar) => bar.label === picked);
  return (
    <View testID="home-week" style={[styles.card, { backgroundColor: t.card }]}>
      <View accessibilityLiveRegion="polite">
        <Txt kind="figure" color={t.cardInk}>
          <Money minor={day?.minor ?? summary.thisWeek} />
        </Txt>
        <Txt kind="small" color={t.cardQuiet}>
          {day ? day.label : 'Kept since Monday'}
        </Txt>
      </View>
      <View style={styles.bars}>
        {bars.map((bar) => {
          const on = bar.label === (picked ?? 'Today');
          return (
            <Pressable
              key={bar.label}
              accessibilityRole="button"
              accessibilityState={{ selected: bar.label === picked }}
              accessibilityLabel={`${bar.label}: ${hidden ? 'amount hidden' : formatNaira(bar.minor)}`}
              onPress={() => {
                buzz.step();
                setPicked(bar.label === picked ? null : bar.label);
              }}
              style={styles.bar}
            >
              <View
                testID="home-bar"
                style={{
                  height: hidden
                    ? LEAST
                    : Math.max(LEAST, Math.round(bar.scale * TALL)),
                  ...FOOT,
                  borderCurve: 'continuous',
                  backgroundColor: on ? onto : off,
                }}
              />
              <Txt
                center
                numberOfLines={1}
                color={on ? t.cardInk : t.cardQuiet}
                maxFontSizeMultiplier={1.1}
                style={styles.day}
              >
                {bar.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: RADIUS.card, borderCurve: 'continuous' },
  bars: {
    flexDirection: 'row',
    height: 110,
    marginTop: 14,
    marginHorizontal: -8,
  },
  bar: { flex: 1, justifyContent: 'flex-end', gap: 6, paddingHorizontal: 4 },
  day: { fontSize: 12, lineHeight: 16 },
});
