import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { followHref } from '~/native/links';
import { Glass } from './glass';
import { Icon, type IconName } from './icon';
import { BRAND, RADIUS, TAP, useTheme } from './theme';
import { Txt } from './type';

/** Anything pressable: it gives a little under the finger (120 ms, 3%), on the UI thread. */
export function Press({
  children,
  style,
  give = 0.97,
  href,
  onPress,
  accessibilityRole,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How far it shrinks. A wide card gives less than a button. */
  give?: number;
  /** Somewhere to go: a screen, a web page or another app (native/links.ts). */
  href?: string;
}) {
  const [down, setDown] = useState(false);
  const still = useReducedMotion();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole={accessibilityRole ?? (href ? 'link' : 'button')}
      pressRetentionOffset={16}
      onPressIn={() => setDown(true)}
      onPressOut={() => setDown(false)}
      onPress={(event) => {
        onPress?.(event);
        if (href) followHref(router, href);
      }}
      {...rest}
    >
      <Animated.View
        style={[
          styles.rest,
          style,
          down &&
            !rest.disabled &&
            (still ? { opacity: 0.8 } : { transform: [{ scale: give }] }),
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

export type ButtonKind =
  'white' | 'black' | 'purple' | 'quiet' | 'ground' | 'card';

/** What a button is drawn in. On the dark look a black button would vanish on its sheet: white there. */
export function useButtonColors(
  kind: ButtonKind,
  disabled: boolean,
): { bg: string; ink: string } {
  const t = useTheme();
  if (disabled)
    return t.look === 'dark'
      ? { bg: '#2f2e33', ink: '#c3c2c6' }
      : { bg: '#e4e0ec', ink: '#5d5966' };
  switch (kind) {
    case 'white':
      return { bg: BRAND.white, ink: BRAND.black };
    case 'black':
      return t.look === 'dark'
        ? { bg: BRAND.white, ink: BRAND.black }
        : { bg: BRAND.black, ink: BRAND.white };
    case 'purple':
      return { bg: BRAND.purple, ink: BRAND.white };
    case 'quiet':
      return { bg: t.sheetTile, ink: t.sheetInk };
    case 'ground':
      return { bg: t.tile, ink: t.ink };
    case 'card':
      return { bg: '#ffffff1f', ink: t.cardInk };
  }
}

/** A button says what it does. `busy` keeps its words and stops a second press. */
export function Button({
  label,
  onPress,
  href,
  kind = 'black',
  small = false,
  full = false,
  icon,
  busy = false,
  disabled = false,
  hint,
  testID,
  style,
  light = false,
}: {
  label: string;
  onPress?: () => void;
  href?: string;
  kind?: ButtonKind;
  small?: boolean;
  full?: boolean;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  hint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /** On a light ground in every look (the lilac moment, a white notice): black stays black. */
  light?: boolean;
}) {
  const own = useButtonColors(kind, disabled);
  const { bg, ink } =
    light && kind === 'black' && !disabled
      ? { bg: BRAND.black, ink: BRAND.white }
      : own;
  return (
    <Press
      href={disabled || busy ? undefined : href}
      onPress={busy ? undefined : onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy }}
      testID={testID}
      style={[
        styles.button,
        small ? styles.small : null,
        full ? styles.full : styles.fit,
        { backgroundColor: bg },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ink} size="small" />
      ) : (
        icon && <Icon name={icon} color={ink} size={small ? 18 : 20} />
      )}
      <Txt
        kind="button"
        color={ink}
        center
        style={small ? styles.smallText : styles.shrink}
      >
        {label}
      </Txt>
    </Press>
  );
}

/** A round button with only an icon: always named for screen readers. */
export function IconButton({
  icon,
  label,
  onPress,
  href,
  on = 'ground',
  selected,
  dot,
  size = TAP,
  plain = false,
  color,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  href?: string;
  on?: 'ground' | 'sheet';
  selected?: boolean;
  /** Something new behind it. */
  dot?: boolean;
  size?: number;
  /** No tile under it. */
  plain?: boolean;
  color?: string;
}) {
  const t = useTheme();
  const ink = color ?? (on === 'sheet' ? t.sheetInk : t.ink);
  return (
    <Press
      onPress={onPress}
      href={href}
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      hitSlop={6}
    >
      {plain ? (
        <View style={[styles.round, { width: size, height: size }]}>
          <Icon name={icon} color={ink} />
        </View>
      ) : (
        <Glass
          radius={size / 2}
          on={on}
          style={[styles.round, { width: size, height: size }]}
        >
          <Icon name={icon} color={ink} />
          {dot && <View style={[styles.dot, { backgroundColor: ink }]} />}
        </Glass>
      )}
    </Press>
  );
}

/** Words that can be pressed inside a card or under a balance: underlined, with room to press. */
export function TextButton({
  label,
  onPress,
  href,
  color,
  accessibilityLabel,
}: {
  label: ReactNode;
  onPress?: () => void;
  href?: string;
  color?: string;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  return (
    <Press
      onPress={onPress}
      href={href}
      accessibilityLabel={
        accessibilityLabel ?? (typeof label === 'string' ? label : undefined)
      }
      style={styles.text}
    >
      <Txt kind="strong" color={color ?? t.ink} style={styles.underline}>
        {label}
      </Txt>
    </Press>
  );
}

/** One tick of the phone's motor: a step chosen, a thing done, a thing refused. Always beside a change people can see. */
export const buzz = {
  step: () => void Haptics.selectionAsync().catch(() => undefined),
  snap: () =>
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
      () => undefined,
    ),
  done: () =>
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    ).catch(() => undefined),
  refused: () =>
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Error,
    ).catch(() => undefined),
};

const styles = StyleSheet.create({
  rest: {
    transform: [{ scale: 1 }],
    transitionProperty: ['transform', 'opacity'],
    transitionDuration: 120,
    transitionTimingFunction: 'ease-out',
  } as ViewStyle,
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    minHeight: 56,
    paddingHorizontal: 26,
    paddingVertical: 10,
    borderRadius: RADIUS.full,
  },
  small: { minHeight: TAP, paddingHorizontal: 18, paddingVertical: 6 },
  smallText: { fontSize: 14.5, lineHeight: 18, flexShrink: 1 },
  shrink: { flexShrink: 1 },
  full: { alignSelf: 'stretch' },
  fit: { alignSelf: 'flex-start' },
  round: { alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute',
    top: 10,
    right: 11,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  text: { minHeight: TAP, justifyContent: 'center', alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
});
