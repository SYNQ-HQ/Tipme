import * as Haptics from 'expo-haptics';
import { Children, useState, type ReactNode } from 'react';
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
import { useGoes } from '~/pad/beside';
import { isPad } from '~/pad/room';
import { Glass } from './glass';
import { Icon, type IconName } from './icon';
import { BRAND, RADIUS, TAP, useBigWords, useTheme } from './theme';
import { Txt } from './type';

/** A button gives a little under the finger; something as wide as the page (`give` near 1) lights up instead. */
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
  give?: number;
  /** Somewhere to go: a screen, a web page or another app (native/links.ts). */
  href?: string;
}) {
  const t = useTheme();
  const [down, setDown] = useState(false);
  const still = useReducedMotion();
  const router = useGoes();
  const row = give > 0.98;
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
          row ? null : styles.rest,
          style,
          // An iPad may have a pointer: what can be pressed lights up under it, as the phone draws it.
          isPad() && !rest.disabled ? styles.pointed : null,
          down &&
            !rest.disabled &&
            (row
              ? give === 1
                ? null
                : { backgroundColor: t.tile }
              : still
                ? { opacity: 0.8 }
                : { transform: [{ scale: give }] }),
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

export type ButtonKind =
  | 'white'
  | 'black'
  | 'purple'
  | 'quiet'
  | 'ground'
  | 'card'
  /** Only words. */
  | 'plain'
  /** On the purple at the top of Home and of Start: white, and see-through. */
  | 'onPurple'
  | 'onPurpleQuiet';

export function useButtonColors(
  kind: ButtonKind,
  disabled: boolean,
): { bg: string; ink: string } {
  const t = useTheme();
  if (disabled)
    return kind === 'onPurple' || kind === 'onPurpleQuiet'
      ? { bg: '#ffffff1f', ink: BRAND.white }
      : { bg: t.tile, ink: t.cardQuiet };
  switch (kind) {
    case 'white':
    case 'black':
    case 'purple':
      return { bg: t.main, ink: t.mainInk };
    case 'quiet':
    case 'ground':
    case 'card':
      return { bg: t.tile, ink: t.ink };
    case 'plain':
      return { bg: 'transparent', ink: t.link };
    case 'onPurple':
      return { bg: BRAND.white, ink: '#000000' };
    case 'onPurpleQuiet':
      return { bg: '#ffffff2b', ink: BRAND.white };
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
  bad = false,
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
  /** The website's look only. */
  light?: boolean;
  /** Something that can't be undone: its words in red. */
  bad?: boolean;
}) {
  const t = useTheme();
  const own = useButtonColors(kind, disabled);
  const ink = bad && !disabled ? t.bad : own.ink;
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
        { backgroundColor: own.bg },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ink} size="small" />
      ) : (
        icon && <Icon name={icon} color={ink} size={small ? 17 : 19} />
      )}
      <Txt kind="button" color={ink} center style={styles.shrink}>
        {label}
      </Txt>
    </Press>
  );
}

/** Two buttons of one width, side by side; over each other when the phone's words are large. */
export function Pair({
  children,
  style,
}: {
  children: ReactNode;
  /** Android: the first is the one that matters, and the wider. */
  lead?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const big = useBigWords();
  return (
    <View style={[styles.pair, big ? styles.over : null, style]}>
      {Children.toArray(children).map((one, at) => (
        <View key={at} style={big ? null : styles.half}>
          {one}
        </View>
      ))}
    </View>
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
  flat = false,
  color,
  main = false,
  disabled = false,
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
  /** On a pane, which nothing passes under: a grey tile, not glass. */
  flat?: boolean;
  color?: string;
  /** The tick that finishes a sheet: purple. */
  main?: boolean;
  /** It can't be pressed yet, and says so. */
  disabled?: boolean;
}) {
  const t = useTheme();
  const ink = main ? t.mainInk : disabled ? t.cardQuiet : (color ?? t.ink);
  const round = [styles.round, { width: size, height: size }];
  const inside = (
    <>
      <Icon name={icon} color={ink} size={plain ? 22 : 18} width={2.5} />
      {dot && <View style={[styles.dot, { backgroundColor: t.bad }]} />}
    </>
  );
  return (
    <Press
      onPress={onPress}
      href={href}
      accessibilityLabel={label}
      disabled={disabled}
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
      }}
      hitSlop={6}
    >
      {plain || main || flat ? (
        <View
          style={[
            round,
            { borderRadius: size / 2 },
            main
              ? { backgroundColor: t.main }
              : flat
                ? { backgroundColor: t.tile }
                : null,
          ]}
        >
          {inside}
        </View>
      ) : (
        <Glass radius={size / 2} on={on} style={round}>
          {inside}
        </Glass>
      )}
    </Press>
  );
}

/** Words that can be pressed inside a list or under a balance, with room to press. */
export function TextButton({
  label,
  onPress,
  href,
  color,
  accessibilityLabel,
  disabled = false,
}: {
  label: ReactNode;
  onPress?: () => void;
  href?: string;
  color?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <Press
      onPress={onPress}
      href={href}
      accessibilityLabel={
        accessibilityLabel ?? (typeof label === 'string' ? label : undefined)
      }
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={styles.text}
    >
      <Txt color={disabled ? t.cardQuiet : (color ?? t.link)}>{label}</Txt>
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
  pointed: { cursor: 'pointer' },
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
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: RADIUS.full,
  },
  small: { minHeight: TAP, paddingHorizontal: 18, paddingVertical: 8 },
  shrink: { flexShrink: 1 },
  full: { alignSelf: 'stretch' },
  fit: { alignSelf: 'flex-start' },
  pair: { flexDirection: 'row', gap: 10 },
  over: { flexDirection: 'column' },
  half: { flex: 1 },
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
});
