import { Fragment, type ComponentRef } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  Keyframe,
  useReducedMotion,
} from 'react-native-reanimated';
import {
  initialWindowMetrics,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { Icon } from './icon';
import type { MenuItem } from './menu';
import { Press } from './press';
import { TAP, useTheme } from './theme';
import { Txt } from './type';

/** What a menu opens from, in the window. A finger is a place with no size. */
export interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Where something stands in the window. */
export const spotOf = (
  view: ComponentRef<typeof View> | null,
  then: (spot: Spot) => void,
): void =>
  view?.measureInWindow((x, y, width, height) => then({ x, y, width, height }));

const WIDE = 280;
const EDGE = 8;
const OUT = Easing.bezier(0.05, 0.7, 0.1, 1);
/** It opens downwards or upwards from what was pressed. */
const opens = (up: boolean) =>
  new Keyframe({
    from: {
      opacity: 0,
      transform: [{ translateY: up ? 8 : -8 }, { scale: 0.94 }],
    },
    to: {
      opacity: 1,
      transform: [{ translateY: 0 }, { scale: 1 }],
      easing: OUT,
    },
  }).duration(180);

/** Google's menu: over the page, beside what was pressed, gone at a touch anywhere else or by going back. */
export function MenuBox({
  from,
  groups,
  onClose,
}: {
  /** None: it is closed. */
  from: Spot | null;
  groups: readonly (readonly MenuItem[])[];
  onClose: () => void;
  /** What opens it: a button in the bar, a row at a touch, or one held down. */
  kind: 'bar' | 'row' | 'held';
}) {
  if (!from) return null;
  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onClose}
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics ?? undefined}>
        <Open from={from} groups={groups} onClose={onClose} />
      </SafeAreaProvider>
    </Modal>
  );
}

function Open({
  from,
  groups,
  onClose,
}: {
  from: Spot;
  groups: readonly (readonly MenuItem[])[];
  onClose: () => void;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const full = groups.filter((group) => group.length > 0);
  // How tall it comes to, near enough to know on which side there is room.
  const tall =
    full.flat().length * TAP * Math.min(fontScale, 1.5) + full.length * 9;
  const below = height - insets.bottom - EDGE - (from.y + from.height);
  const above = from.y - insets.top - EDGE;
  const up = below < tall && above > below;
  const right = from.x + from.width / 2 > width / 2;
  const choices = full.some((group) => group.some((item) => 'on' in item));
  return (
    <View style={styles.fill}>
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityLabel="Close menu"
        onPress={onClose}
      />
      <Animated.View
        testID="menu"
        accessibilityViewIsModal
        accessibilityRole="menu"
        entering={still ? FadeIn.duration(120) : opens(up)}
        style={[
          styles.menu,
          {
            backgroundColor: t.floating,
            maxHeight: Math.max(120, up ? above : below) - EDGE,
          },
          up
            ? { bottom: height - from.y + 4 }
            : { top: from.y + from.height + 4 },
          right
            ? { right: Math.max(EDGE, width - from.x - from.width) }
            : { left: Math.max(EDGE, from.x) },
        ]}
      >
        <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
          {full.map((group, at) => (
            <Fragment key={at}>
              {at > 0 && (
                <View style={[styles.line, { backgroundColor: t.cardLine }]} />
              )}
              {group.map((item) => {
                const ink = item.off
                  ? t.cardQuiet
                  : item.bad
                    ? t.bad
                    : item.on
                      ? t.lilacInk
                      : t.cardInk;
                const mark = item.on ? 'check' : item.icon;
                return (
                  <Press
                    key={item.label}
                    accessibilityRole="menuitem"
                    accessibilityLabel={
                      item.note ? `${item.label}, ${item.note}` : item.label
                    }
                    accessibilityState={{
                      disabled: item.off,
                      ...(item.on === undefined ? {} : { selected: item.on }),
                    }}
                    disabled={item.off}
                    onPress={() => {
                      // Away first: what it opens (a sheet, a question) would otherwise come up under it.
                      onClose();
                      item.onPress();
                    }}
                    style={[
                      styles.item,
                      item.on ? { backgroundColor: t.lilac } : null,
                      item.off ? styles.off : null,
                    ]}
                  >
                    {mark ? (
                      <Icon
                        name={mark}
                        size={24}
                        color={item.on || item.bad ? ink : t.cardQuiet}
                      />
                    ) : (
                      choices && <View style={styles.gap} />
                    )}
                    <Txt
                      kind="label"
                      color={ink}
                      style={styles.words}
                      maxFontSizeMultiplier={1.5}
                    >
                      {item.label}
                    </Txt>
                    {item.note && (
                      <Txt kind="small" color={item.on ? ink : t.cardQuiet}>
                        {item.note}
                      </Txt>
                    )}
                  </Press>
                );
              })}
            </Fragment>
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  menu: {
    position: 'absolute',
    minWidth: 200,
    maxWidth: WIDE,
    padding: 4,
    borderRadius: 16,
    elevation: 3,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TAP,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  off: { opacity: 0.6 },
  gap: { width: 24 },
  words: { flex: 1 },
  line: { height: 1, marginVertical: 4, marginHorizontal: 12 },
});
