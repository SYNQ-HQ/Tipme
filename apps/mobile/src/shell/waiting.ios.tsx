import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useWhiteClock } from '~/ui/clock';
import { Purple, TOP } from '~/ui/purple';
import { useTheme } from '~/ui/theme';

/** Before the dashboard is known: the launch screen, still up, or under its purple what went wrong. */
export function Waiting({
  label = 'Loading',
  children,
}: {
  label?: string;
  children?: ReactNode;
}) {
  useWhiteClock(true, true);
  return <Launch label={label}>{children}</Launch>;
}

/** The picture itself, for a page whose clock is white anyway. */
export function Launch({
  label,
  children,
}: {
  label: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={[styles.page, { backgroundColor: t.ground }]}>
      <View testID="launch-top" style={styles.top} aria-hidden>
        <Purple />
      </View>
      {children ? (
        <View style={styles.words}>{children}</View>
      ) : (
        <View
          accessible
          accessibilityLabel={label}
          accessibilityState={{ busy: true }}
          style={styles.wait}
        >
          <Animated.View style={LATE}>
            <ActivityIndicator color={t.cardQuiet} />
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  top: { height: TOP },
  words: { flex: 1, paddingHorizontal: 16, paddingTop: 26 },
  wait: { flex: 1, alignItems: 'center', paddingTop: 60 },
});
/** Most phones never see it: only a slow answer needs to look like one. */
const LATE = {
  animationName: { from: { opacity: 0 }, to: { opacity: 1 } },
  animationDuration: 200,
  animationDelay: 1200,
  animationFillMode: 'both',
} as const;
