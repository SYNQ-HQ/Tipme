import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Icon } from '~/ui/icon';
import { buzz } from '~/ui/press';
import { useTheme } from '~/ui/theme';

/** Settling, with nothing thrown: no bounce. */
const SETTLE = { duration: 300, dampingRatio: 1 } as const;
type Places = Record<string, number>;

/**
 * A few rows that change places by the handle at their left, each given the height of the tallest. The row under
 * the finger follows it, the others make room, and only letting go says where it went. Each row stands where `places` says, whatever
 * order it is drawn in, so nothing jumps when the new order comes back.
 */
export function Order<T>({
  items,
  keyOf,
  onMove,
  disabled = false,
  children,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  /** How many places down (or up, below zero). False puts it back. */
  onMove: (item: T, by: number) => Promise<boolean>;
  disabled?: boolean;
  children: (item: T, i: number, grip: ReactNode) => ReactNode;
}) {
  const keys = items.map(keyOf);
  const order = keys.join('\n');
  const drawn = useRef(new Map<string, ComponentRef<typeof View>>());
  const [talls, setTalls] = useState<Readonly<Record<string, number>>>({});
  const known = keys.flatMap((key) => talls[key] ?? []);
  const height = known.length > 0 ? Math.max(...known) : 64;
  // Its new place rounds to the screen's pixels again, which makes the same row a pixel taller or shorter: followed,
  // that would never end.
  const tell = (key: string, tall: number) => {
    if (tall > 0)
      setTalls((was) =>
        Math.abs((was[key] ?? 0) - tall) < 1 ? was : { ...was, [key]: tall },
      );
  };
  const places = useSharedValue<Places>(placesOf(keys));
  const held = useSharedValue<string | null>(null);
  const away = useSharedValue(0);
  useLayoutEffect(() => {
    for (const [key, row] of drawn.current)
      row.measure?.((_x, _y, _width, tall) => tell(key, tall));
  }, [order]);
  // Added, taken away, or moved elsewhere.
  useLayoutEffect(() => {
    places.set(placesOf(order.split('\n')));
  }, [order, places]);
  const move = async (item: T, by: number) => {
    if (by !== 0 && !(await onMove(item, by))) places.set(placesOf(keys));
  };
  return (
    <View style={{ height: height * items.length }}>
      {items.map((item, i) => (
        <Placed
          key={keys[i]}
          id={keys[i]!}
          height={height}
          count={items.length}
          places={places}
          held={held}
          away={away}
          disabled={disabled}
          onDrop={(by) => void move(item, by)}
        >
          {(grip) => (
            <View
              ref={(row) => {
                if (row) drawn.current.set(keys[i]!, row);
                else drawn.current.delete(keys[i]!);
              }}
              onLayout={(event) =>
                tell(keys[i]!, event.nativeEvent.layout.height)
              }
            >
              {children(item, i, grip)}
            </View>
          )}
        </Placed>
      ))}
    </View>
  );
}
const placesOf = (keys: readonly string[]): Places =>
  Object.fromEntries(keys.map((key, i) => [key, i]));

function Placed({
  id,
  height,
  count,
  places,
  held,
  away,
  disabled,
  onDrop,
  children,
}: {
  id: string;
  height: number;
  count: number;
  places: SharedValue<Places>;
  held: SharedValue<string | null>;
  away: SharedValue<number>;
  disabled: boolean;
  onDrop: (by: number) => void;
  children: (grip: ReactNode) => ReactNode;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const from = useSharedValue(0);
  // Until something has moved, a row is simply where it is.
  const moved = useSharedValue(false);
  const drag = Gesture.Pan()
    .enabled(!disabled)
    .minDistance(1)
    .onStart(() => {
      from.set(places.get()[id] ?? 0);
      away.set(0);
      held.set(id);
      scheduleOnRN(buzz.snap);
    })
    .onUpdate(({ translationY }) => {
      const start = from.get();
      // It can't leave the list.
      const y = Math.min(
        Math.max(translationY, -start * height),
        (count - 1 - start) * height,
      );
      away.set(y);
      const to = Math.round(start + y / height);
      const now = places.get();
      const at = now[id] ?? 0;
      if (to === at) return;
      const next: Places = {};
      for (const key of Object.keys(now)) {
        const place = now[key]!;
        next[key] =
          key === id
            ? to
            : place > at && place <= to
              ? place - 1
              : place < at && place >= to
                ? place + 1
                : place;
      }
      places.set(next);
      scheduleOnRN(buzz.step);
    })
    .onFinalize(() => {
      if (held.get() !== id) return;
      held.set(null);
      scheduleOnRN(onDrop, (places.get()[id] ?? 0) - from.get());
    });
  const place = useAnimatedStyle(() => {
    const at = (places.get()[id] ?? 0) * height;
    const up = held.get() === id;
    if (up || held.get()) moved.set(true);
    return {
      zIndex: up ? 2 : 1,
      transform: [
        {
          translateY: up
            ? from.get() * height + away.get()
            : moved.get() && !still
              ? withSpring(at, SETTLE)
              : at,
        },
      ],
      boxShadow: up ? '0 6px 20px #00000033' : '0 0 0 #00000000',
    };
  });
  const line = useAnimatedStyle(() => ({
    opacity: (places.get()[id] ?? 0) === 0 || held.get() === id ? 0 : 1,
  }));
  return (
    <Animated.View style={[styles.placed, { height }, place]}>
      {children(
        <GestureDetector gesture={drag}>
          <View
            testID={`grip ${id}`}
            style={styles.grip}
            accessibilityElementsHidden
          >
            <Icon name="grip" color={t.cardQuiet} size={17} />
          </View>
        </GestureDetector>,
      )}
      <Animated.View
        pointerEvents="none"
        style={[styles.line, { backgroundColor: t.cardLine }, line]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  placed: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    justifyContent: 'center',
  },
  // A finger's worth of handle, without the row growing for it.
  grip: {
    width: 44,
    height: 44,
    marginVertical: -4,
    marginLeft: -12,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: {
    position: 'absolute',
    top: 0,
    left: 50,
    right: 16,
    height: StyleSheet.hairlineWidth,
  },
});
