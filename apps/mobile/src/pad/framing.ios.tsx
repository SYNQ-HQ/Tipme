import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInLeft,
  SlideOutLeft,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TOP } from '~/ui/purple';
import { useTheme } from '~/ui/theme';
import { bell as notices, useBellOpen } from './bell';
import { Bell } from './bell-button';
import type { FramingProps } from './framing-props';
import { BehindContext, useBehind, type Behind } from './hero';
import { Notices } from './notices';
import { sidebar, useRoom, useSidebar, useWindowed } from './room';
import { Sidebar, TopBar } from './sidebar';
import { WidthContext } from './width';

/** What the sidebar takes from the page beside it, and the bar from the page under it. */
export const SIDE = 266;
export const ABOVE = 80;
/** A window of its own has no clock at the top. */
const CLOCK = 24;
/** Someone's picture in the sidebar. */
export const MARK = 36;

/** How an iPad draws a frame (pad/frame.tsx): glass over the page, with Home's purple running on behind it. */
export function Framing({ first, bell, path, children, ...bar }: FramingProps) {
  const t = useTheme();
  const room = useRoom();
  const side = useSidebar();
  const still = useReducedMotion();
  const windowed = useWindowed();
  const rung = useBellOpen();
  useEffect(() => notices.leave, [path]);

  const y = useSharedValue(0);
  const [end, setEnd] = useState(TOP);
  const [past, setPast] = useState(false);
  const above =
    room === 'upright' || (room === 'wide' && !side)
      ? ABOVE - (windowed ? CLOCK : 0)
      : 0;
  const behind = useMemo(
    (): Behind => ({ y, end, setEnd, past, setPast, above }),
    [y, end, past, above],
  );

  const pad = room !== 'phone';
  const { width } = useWindowDimensions();
  const taken = side === 'beside' ? SIDE : 0;
  const home = pad && first;
  const parts = { ...bar, onSide: () => sidebar.toggle(room) };
  return (
    <BehindContext value={behind}>
      <View style={[styles.fill, { backgroundColor: t.ground }]}>
        {home && <Purple />}
        <View
          style={[
            styles.fill,
            pad && {
              marginLeft: taken,
              marginTop: above,
            },
          ]}
        >
          <WidthContext value={pad ? width - taken : null}>
            <SafeAreaProvider style={styles.clear}>{children}</SafeAreaProvider>
          </WidthContext>
        </View>
        {pad && side !== 'beside' && (
          <TopBar
            {...parts}
            white={home && !past}
            windowed={windowed}
            bell={bell && home && <Bell white={!past} />}
          />
        )}
        {rung && home && bell && <Notices />}
        {side === 'over' && (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(150)}
            style={StyleSheet.absoluteFill}
          >
            <Pressable
              accessibilityLabel="Close sidebar"
              onPress={() => sidebar.leave()}
              style={[styles.fill, styles.dim]}
            />
          </Animated.View>
        )}
        {side && (
          <Animated.View
            key={side}
            testID="sidebar"
            accessibilityViewIsModal={side === 'over'}
            onAccessibilityEscape={
              side === 'over' ? () => sidebar.leave() : undefined
            }
            entering={
              still
                ? FadeIn.duration(150)
                : SlideInLeft.springify().duration(300).dampingRatio(1)
            }
            exiting={still ? FadeOut.duration(120) : SlideOutLeft.duration(200)}
            style={[styles.side, windowed ? styles.higher : null]}
          >
            <Sidebar {...parts} width={side === 'over' ? 290 : 246} />
          </Animated.View>
        )}
      </View>
    </BehindContext>
  );
}
/** The purple behind the frame, and the page's own ground sliding up over it as the page is scrolled. */
function Purple() {
  const t = useTheme();
  const { y, end, above } = useBehind();
  const slides = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.max(0, above + end - (y?.get() ?? 0)) }],
  }));
  return (
    <View
      testID="behind"
      style={[
        StyleSheet.absoluteFill,
        {
          experimental_backgroundImage: `linear-gradient(to bottom, #823cfb 0px, #6a1fe8 ${above + end}px)`,
        },
      ]}
      pointerEvents="none"
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: t.ground }, slides]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clear: { backgroundColor: 'transparent' },
  side: {
    position: 'absolute',
    left: 10,
    top: 34,
    bottom: 14,
    borderRadius: 28,
    boxShadow: '0 10px 34px #0000001f',
  },
  higher: { top: 10 },
  dim: { backgroundColor: '#0003' },
});
