import * as Haptics from 'expo-haptics';
import { Children, useContext, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { followHref } from '~/native/links';
import { useGoes } from '~/pad/beside';
import { HeldContext, PulledContext } from './held';
import { Icon, type IconName } from './icon';
import { BRAND, RADIUS, TAP, useBigWords, useTheme } from './theme';
import { Txt } from './type';

/** What says where a thing stands goes on what is around it, which also cuts the ripple at its corners. */
const OUTSIDE = [
  'alignSelf',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
] as const satisfies readonly (keyof ViewStyle)[];
const CORNERS = [
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
] as const satisfies readonly (keyof ViewStyle)[];
const pick = (style: ViewStyle, names: readonly (keyof ViewStyle)[]) =>
  Object.fromEntries(
    names.flatMap((name) =>
      style[name] === undefined ? [] : [[name, style[name]]],
    ),
  ) as ViewStyle;
const NOWHERE = Object.fromEntries(OUTSIDE.map((name) => [name, undefined]));

/** Anything that can be pressed: Android's ripple spreads from under the finger, and nothing shrinks. */
export function Press({
  children,
  style,
  give = 0.97,
  href,
  onPress,
  accessibilityRole,
  ripple,
  hitSlop,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 1: nothing to show under the finger. */
  give?: number;
  /** Somewhere to go: a screen, a web page or another app (native/links.ts). */
  href?: string;
  /** What the ripple is made of, where it isn't the page's own ink. */
  ripple?: string;
}) {
  const t = useTheme();
  const router = useGoes();
  const held = useContext(HeldContext);
  const pulled = useContext(PulledContext);
  const flat = StyleSheet.flatten(style) ?? {};
  // Room to press past its own edge, which cutting at the edge would take away again.
  const past = Boolean(hitSlop);
  // The whole of what it stands in opens a menu: a button of its own would keep the touch from it.
  if (pulled) return <View style={style}>{children}</View>;
  return (
    <View
      style={[
        pick(flat, OUTSIDE),
        past ? null : [styles.cut, pick(flat, CORNERS)],
      ]}
    >
      <Pressable
        accessibilityRole={accessibilityRole ?? (href ? 'link' : 'button')}
        pressRetentionOffset={16}
        hitSlop={hitSlop}
        android_ripple={
          give === 1
            ? undefined
            : { color: `${ripple ?? t.ink}24`, borderless: past }
        }
        onPress={(event) => {
          onPress?.(event);
          if (href) followHref(router, href);
        }}
        onLongPress={held?.onLongPress}
        {...rest}
        style={[flat, NOWHERE]}
      >
        {children}
      </Pressable>
    </View>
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
  /** On the purple at the top of Home and of Start: white, and deep purple. */
  | 'onPurple'
  | 'onPurpleQuiet';

export function useButtonColors(
  kind: ButtonKind,
  disabled: boolean,
): { bg: string; ink: string } {
  const t = useTheme();
  if (disabled)
    return kind === 'onPurple' || kind === 'onPurpleQuiet'
      ? { bg: '#ffffff33', ink: BRAND.white }
      : kind === 'plain'
        ? { bg: 'transparent', ink: t.cardQuiet }
        : { bg: `${t.ink}1a`, ink: t.cardQuiet };
  switch (kind) {
    case 'white':
    case 'black':
    case 'purple':
      return { bg: t.main, ink: t.mainInk };
    case 'quiet':
    case 'ground':
    case 'card':
      return { bg: t.fill, ink: t.fillInk };
    case 'plain':
      return { bg: 'transparent', ink: t.link };
    case 'onPurple':
      return { bg: BRAND.white, ink: '#5800c8' };
    case 'onPurpleQuiet':
      return { bg: '#5800c8', ink: BRAND.white };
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
  light?: boolean;
  /** Something that can't be undone: only its words, in red. */
  bad?: boolean;
}) {
  const t = useTheme();
  const own = useButtonColors(kind, disabled);
  const red = bad && !disabled;
  const ink = red ? t.bad : own.ink;
  const words = small || kind === 'plain';
  return (
    <Press
      href={disabled || busy ? undefined : href}
      onPress={busy ? undefined : onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy }}
      testID={testID}
      ripple={ink}
      style={[
        styles.button,
        words ? styles.small : null,
        full ? styles.full : styles.fit,
        { backgroundColor: red ? 'transparent' : own.bg },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ink} size="small" />
      ) : (
        icon && <Icon name={icon} color={ink} size={words ? 18 : 20} />
      )}
      <Txt
        kind="button"
        color={ink}
        center
        maxFontSizeMultiplier={1.5}
        style={[styles.shrink, words ? styles.smallWords : null]}
      >
        {label}
      </Txt>
    </Press>
  );
}

/** Two buttons, side by side and of one width unless one leads; over each other when the phone's words are large. */
export function Pair({
  children,
  lead = false,
  style,
}: {
  children: ReactNode;
  /** Android: the first is the one that matters, and takes the room the other leaves. */
  lead?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const big = useBigWords();
  return (
    <View style={[styles.pair, big ? styles.over : null, style]}>
      {Children.toArray(children).map((one, at) => (
        <View
          key={at}
          style={
            big
              ? null
              : !lead
                ? styles.half
                : at === 0
                  ? styles.lead
                  : styles.own
          }
        >
          {one}
        </View>
      ))}
    </View>
  );
}

/** A bare icon with a round of 48 to press: always named for screen readers. */
export function IconButton({
  icon,
  label,
  onPress,
  href,
  selected,
  dot,
  size = TAP,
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
  plain?: boolean;
  /** On a pane: a tile under it. */
  flat?: boolean;
  color?: string;
  /** The one that finishes: purple. */
  main?: boolean;
  /** It can't be pressed yet, and says so. */
  disabled?: boolean;
}) {
  const t = useTheme();
  const wide = Math.max(size, TAP);
  const ink = main ? t.mainInk : disabled ? t.cardQuiet : (color ?? t.ink);
  return (
    <Press
      onPress={onPress}
      href={href}
      accessibilityLabel={label}
      disabled={disabled}
      ripple={ink}
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
      }}
      style={[
        styles.round,
        { width: wide, height: wide, borderRadius: wide / 2 },
        main && !disabled
          ? { backgroundColor: t.main }
          : flat
            ? { backgroundColor: t.tile }
            : null,
      ]}
    >
      <Icon name={icon} color={ink} size={24} />
      {dot && <View style={[styles.dot, { backgroundColor: t.bad }]} />}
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
  const ink = disabled ? t.cardQuiet : (color ?? t.link);
  return (
    <Press
      onPress={onPress}
      href={href}
      accessibilityLabel={
        accessibilityLabel ?? (typeof label === 'string' ? label : undefined)
      }
      disabled={disabled}
      accessibilityState={{ disabled }}
      ripple={ink}
      style={styles.text}
    >
      <Txt kind="small" weight={700} color={ink}>
        {label}
      </Txt>
    </Press>
  );
}

const felt = (what: Haptics.AndroidHaptics) =>
  void Haptics.performAndroidHapticsAsync(what).catch(() => undefined);
/**
 * One tick of the phone's motor: a step chosen, a thing done, a thing refused. Android's own, so it is as
 * strong as the person set it, and silent where they turned it off. Always beside a change people can see.
 */
export const buzz = {
  step: () => felt(Haptics.AndroidHaptics.Segment_Tick),
  snap: () => felt(Haptics.AndroidHaptics.Gesture_End),
  /** Something was held down. */
  held: () => felt(Haptics.AndroidHaptics.Long_Press),
  done: () => felt(Haptics.AndroidHaptics.Confirm),
  refused: () => felt(Haptics.AndroidHaptics.Reject),
};

const styles = StyleSheet.create({
  cut: { overflow: 'hidden' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 56,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: RADIUS.full,
  },
  small: { minHeight: TAP, paddingHorizontal: 16, paddingVertical: 8 },
  smallWords: { fontSize: 14, lineHeight: 20 },
  shrink: { flexShrink: 1 },
  full: { alignSelf: 'stretch' },
  fit: { alignSelf: 'flex-start' },
  pair: { flexDirection: 'row', gap: 8 },
  over: { flexDirection: 'column' },
  half: { flex: 1 },
  lead: { flex: 1, minWidth: '45%' },
  // Beside one that leads: as wide as its words, so they stay on one line.
  own: { flexShrink: 1 },
  round: { alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute',
    top: 11,
    right: 12,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  text: {
    minHeight: TAP,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    marginHorizontal: -12,
    borderRadius: RADIUS.full,
  },
});
