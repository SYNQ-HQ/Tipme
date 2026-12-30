import { useEffect } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeOut,
  Keyframe,
  useReducedMotion,
  FadeIn,
} from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Notifications } from '~/shell/notifications';
import { InFlow } from '~/ui/bar';
import { OnSheet, useTheme } from '~/ui/theme';
import { bell } from './bell';
import { WidthContext } from './width';

/** It grows out of the bell at its top right. */
const GROWS = new Keyframe({
  from: { opacity: 0, transform: [{ scale: 0.92 }] },
  to: {
    opacity: 1,
    transform: [{ scale: 1 }],
    easing: Easing.bezier(0.23, 1, 0.32, 1),
  },
}).duration(220);
const STEP = { title: 'Notifications', away: () => undefined, open: true };

/** What happened, over the page it was asked from: it goes at a press beside it, or once a row is opened. */
export function Notices() {
  const t = useTheme();
  const still = useReducedMotion();
  const { height } = useWindowDimensions();
  // Gone with its page, it isn't there when the page is come back to.
  useEffect(() => bell.leave, []);
  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={bell.leave}
      style={StyleSheet.absoluteFill}
    >
      <Pressable
        accessibilityLabel="Close notifications"
        onPress={bell.leave}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View
        testID="bell"
        entering={still ? FadeIn.duration(150) : GROWS}
        exiting={FadeOut.duration(150)}
        style={[
          styles.over,
          {
            backgroundColor: t.sheet,
            height: Math.min(640, height - 130),
            borderColor: t.cardLine,
          },
        ]}
      >
        <WidthContext value={null}>
          <SafeAreaProvider style={styles.clip}>
            <OnSheet value>
              <InFlow value={STEP}>
                <Notifications />
              </InFlow>
            </OnSheet>
          </SafeAreaProvider>
        </WidthContext>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  over: {
    position: 'absolute',
    top: 86,
    right: 16,
    width: 390,
    borderRadius: 34,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    transformOrigin: '92% 0%',
    boxShadow: '0 24px 80px #00000047',
  },
  clip: {
    flex: 1,
    borderRadius: 34,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: 'transparent',
    paddingTop: 18,
  },
});
