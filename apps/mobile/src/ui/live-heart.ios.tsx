import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  SensorType,
  useAnimatedReaction,
  useAnimatedSensor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { HeartMood } from '@/components/dashboard-redesign/heart';
import { gaze, leanOf, type Lean } from './gaze';
import { Heart } from './heart';
import { buzz } from './press';

/** The furthest its eyes go, of its own size. */
const REACH = 0.027;
/** How much of the way to where the phone is now the middle moves each time: held still, it looks ahead again. */
const SETTLE = 0.01;
const SQUEEZED = 650;

/**
 * The heart on Start: its eyes go where the phone leans, and it squeezes under a finger. Decoration, so a
 * screen reader never lands on it; with less motion asked for, it keeps still.
 */
export function LiveHeart({
  size,
  mood = 'glad',
  testID,
  onShown,
}: {
  size: number;
  mood?: HeartMood;
  testID?: string;
  onShown?: () => void;
}) {
  const still = useReducedMotion();
  // The page stays under those that follow it: no sensor runs for a heart nobody sees.
  const seen = useIsFocused();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const eyes = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() * REACH * size },
      { translateY: y.get() * REACH * size },
    ],
  }));

  const [squeezed, setSqueezed] = useState(false);
  const [thrown, setThrown] = useState<{ id: number; at: number }[]>([]);
  const count = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const press = useSharedValue(1);
  const body = useAnimatedStyle(() => ({
    transform: [
      {
        scaleX: interpolate(
          press.get(),
          [0, 1 / 3, 2 / 3, 1],
          [1, 1.09, 0.97, 1],
        ),
      },
      {
        scaleY: interpolate(
          press.get(),
          [0, 1 / 3, 2 / 3, 1],
          [1, 0.88, 1.04, 1],
        ),
      },
    ],
  }));
  const squeeze = () => {
    buzz.snap();
    setSqueezed(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSqueezed(false), SQUEEZED);
    if (still) return;
    press.set(0);
    press.set(
      withTiming(1, { duration: 380, easing: Easing.bezier(0, 0, 0.58, 1) }),
    );
    count.current += 1;
    const id = count.current;
    setThrown((all) => [
      ...all.slice(-4),
      { id, at: 0.3 + Math.random() * 0.4 },
    ]);
  };

  return (
    <View style={{ width: size, height: size }} aria-hidden>
      {seen && !still && <Leaning x={x} y={y} />}
      <Pressable accessible={false} testID={testID} onPress={squeeze}>
        <Animated.View style={[styles.body, body]}>
          <View style={squeezed ? styles.gone : null}>
            <Heart mood={mood} size={size} look={eyes} onShown={onShown} />
          </View>
          {squeezed && (
            <Image
              testID="heart-squeezed"
              source={require('../../assets/heart/squeeze.webp')}
              style={StyleSheet.absoluteFill}
            />
          )}
        </Animated.View>
      </Pressable>
      {thrown.map(({ id, at }) => (
        <Animated.View
          key={id}
          pointerEvents="none"
          style={[styles.thrown, UP, { left: at * size, top: size * 0.08 }]}
        >
          <Svg width={26} height={24} viewBox="0 0 26 24">
            <Path
              fill="#ffffff"
              d="M13 23C5 17 1 12 1 7.5a6 6 0 0 1 12-1.5 6 6 0 0 1 12 1.5C25 12 21 17 13 23z"
            />
          </Svg>
        </Animated.View>
      ))}
    </View>
  );
}

/** Reads the phone's own sense of down for as long as it is here. */
function Leaning({ x, y }: { x: SharedValue<number>; y: SharedValue<number> }) {
  const { sensor } = useAnimatedSensor(SensorType.GRAVITY);
  const middle = useSharedValue<Lean | null>(null);
  useAnimatedReaction(
    () => sensor.get(),
    (down) => {
      // Nothing felt yet, or a phone that feels nothing.
      if (down.x === 0 && down.y === 0 && down.z === 0) return;
      const lean = leanOf(down);
      const from = middle.get() ?? lean;
      const to = gaze(lean, from);
      x.set(to.x);
      y.set(to.y);
      middle.set({
        side: from.side + (lean.side - from.side) * SETTLE,
        back: from.back + (lean.back - from.back) * SETTLE,
      });
    },
  );
  return null;
}

const styles = StyleSheet.create({
  body: { transformOrigin: ['50%', '88%', 0] },
  gone: { opacity: 0 },
  thrown: { position: 'absolute' },
});
const UP = {
  animationName: {
    from: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    to: { opacity: 0, transform: [{ translateY: -70 }, { scale: 0.7 }] },
  },
  animationDuration: 900,
  animationTimingFunction: 'ease-out',
  animationFillMode: 'both',
} as const;
