import { useLayoutEffect, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Wordmark } from '~/ui/avatar';
import { useWhiteClock } from '~/ui/clock';
import { Heart } from '~/ui/heart';
import { Screen } from '~/ui/screen';
import { BRAND } from '~/ui/theme';
import { WIDE } from './launch-heart';
import { heartComing, heartDrawn } from './splash';

/** Before the dashboard is known: the launch screen, still up. What went wrong is on a page as quiet as the rest. */
export function Waiting({
  label = 'Loading',
  children,
}: {
  label?: string;
  children?: ReactNode;
}) {
  if (children)
    return <Screen mark={<Wordmark height={26} />}>{children}</Screen>;
  return <Still label={label} />;
}
function Still({ label }: { label: string }) {
  useWhiteClock(true, true);
  return <Launch label={label} />;
}

/** The phone's own launch screen, drawn again, for a page whose clock is white anyway. */
export function Launch({ label }: { label: string }) {
  useLayoutEffect(heartComing, []);
  return (
    <View
      testID="launch"
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={styles.page}
    >
      <View testID="launch-heart" style={styles.heart}>
        <Heart mood="glad" size={WIDE} onShown={heartDrawn} />
        <Animated.View style={[styles.wait, LATE]}>
          <ActivityIndicator color={BRAND.white} />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.purple,
  },
  heart: { width: WIDE, height: WIDE },
  wait: { position: 'absolute', top: WIDE + 24, left: 0, right: 0 },
});
/** Most phones never see it: only a slow answer needs to look like one. */
const LATE = {
  animationName: { from: { opacity: 0 }, to: { opacity: 1 } },
  animationDuration: 200,
  animationDelay: 1200,
  animationFillMode: 'both',
} as const;
