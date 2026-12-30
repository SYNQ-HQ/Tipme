import { Fragment, useRef, useState, type ComponentRef } from 'react';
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
import { Icon, type IconName } from './icon';
import { IconButton, Press } from './press';
import { TAP, useTheme } from './theme';
import { Txt } from './type';

export interface MenuItem {
  label: string;
  /** Small, at its end: how many there are. */
  note?: string;
  icon?: IconName;
  /** One of several: whether it is the one chosen. */
  on?: boolean;
  /** Something that can't be undone: red, and last. */
  bad?: boolean;
  /** Can't be chosen now. */
  off?: boolean;
  onPress: () => void;
}
/** A button in the bar that opens a menu; a line stands between its groups. */
export interface BarMenu {
  /** What it is for. */
  label: string;
  icon?: IconName;
  /** In the place of an icon: the one that is chosen. */
  words?: string;
  /** What it changed is in force. */
  active?: boolean;
  groups: readonly (readonly MenuItem[])[];
}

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

/** The bar's button that opens one: an icon, three dots, or the words of what is chosen. */
export function MenuButton({ menu }: { menu: BarMenu }) {
  const t = useTheme();
  const own = useRef<ComponentRef<typeof View>>(null);
  const [from, setFrom] = useState<Spot | null>(null);
  const open = () => spotOf(own.current, setFrom);
  const ink = menu.active ? t.link : t.ink;
  return (
    <View ref={own} collapsable={false}>
      {menu.words ? (
        <Press
          accessibilityLabel={`${menu.label}: ${menu.words}`}
          onPress={open}
          style={styles.button}
        >
          <Txt kind="label" color={t.link} maxFontSizeMultiplier={1.3}>
            {menu.words}
          </Txt>
          <Icon name="updown" color={t.link} size={18} />
        </Press>
      ) : (
        <IconButton
          icon={menu.icon ?? 'more'}
          label={menu.label}
          color={ink}
          onPress={open}
        />
      )}
      <MenuBox from={from} groups={menu.groups} onClose={() => setFrom(null)} />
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
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: TAP,
    paddingHorizontal: 12,
    borderRadius: 99,
  },
});
