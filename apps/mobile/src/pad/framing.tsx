import { useWindowDimensions, StyleSheet, View, Pressable } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInLeft,
  SlideOutLeft,
  useReducedMotion,
} from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useHardwareBack } from '~/ui/bar';
import { RADIUS, useTheme } from '~/ui/theme';
import type { FramingProps } from './framing-props';
import { sidebar, usePad, useRoom, useSidebar } from './room';
import { OPENED, OVER, Opened, STRIP, Strip } from './sidebar';
import { WidthContext } from './width';

/** Someone's picture in the strip. */
export const MARK = 40;

/**
 * How Android draws a frame (pad/frame.tsx): a strip with the places at the side, which names every place where
 * the screen is wide enough, and opens over the page where it isn't. On a phone the same views hold only the
 * pages, so nothing typed goes when one is unfolded.
 */
export function Framing({
  bell: _,
  first: __,
  path: ___,
  children,
  ...bar
}: FramingProps) {
  const t = useTheme();
  const pad = usePad();
  const room = useRoom();
  const side = useSidebar();
  const still = useReducedMotion();
  const { width } = useWindowDimensions();
  const taken = !pad ? 0 : side === 'beside' ? OPENED : STRIP;
  const parts = { ...bar, onSide: () => sidebar.toggle(room) };
  useHardwareBack(side === 'over', sidebar.leave);
  return (
    <View style={[styles.fill, { backgroundColor: t.ground }]}>
      <View
        style={[styles.fill, { marginLeft: taken }]}
        importantForAccessibility={
          side === 'over' ? 'no-hide-descendants' : 'auto'
        }
      >
        <WidthContext value={pad ? width - taken : null}>
          <SafeAreaProvider style={styles.clear}>{children}</SafeAreaProvider>
        </WidthContext>
      </View>
      {pad && (
        <View
          testID="strip"
          style={[styles.side, { width: taken }]}
          importantForAccessibility={
            side === 'over' ? 'no-hide-descendants' : 'auto'
          }
        >
          {side === 'beside' ? <Opened {...parts} /> : <Strip {...parts} />}
        </View>
      )}
      {side === 'over' && (
        <Animated.View
          entering={FadeIn.duration(200)}
          exiting={FadeOut.duration(150)}
          style={StyleSheet.absoluteFill}
        >
          <Pressable
            accessibilityLabel="Close menu"
            onPress={() => sidebar.leave()}
            style={[styles.fill, styles.dim]}
          />
        </Animated.View>
      )}
      {side === 'over' && (
        <Animated.View
          testID="sidebar"
          accessibilityViewIsModal
          entering={
            still
              ? FadeIn.duration(150)
              : SlideInLeft.springify().duration(300).dampingRatio(1)
          }
          exiting={still ? FadeOut.duration(120) : SlideOutLeft.duration(200)}
          style={[
            styles.side,
            styles.over,
            { width: OVER, backgroundColor: t.sheet },
          ]}
        >
          <Opened {...parts} over />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clear: { flex: 1, backgroundColor: 'transparent' },
  side: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  over: {
    borderTopRightRadius: RADIUS.sheet,
    borderBottomRightRadius: RADIUS.sheet,
    overflow: 'hidden',
  },
  dim: { backgroundColor: '#00000052' },
});
