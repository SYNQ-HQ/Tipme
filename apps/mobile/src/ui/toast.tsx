import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { buzz } from './press';
import { BRAND, RADIUS, useTheme } from './theme';
import { Txt } from './type';

/** A short line at the bottom of the screen, gone after a few seconds ("Link copied"), and read out. */
const SHOWN_MS = 3200;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const IN = FadeInDown.duration(300).easing(EASE_OUT);
const OUT = FadeOutDown.duration(250).easing(EASE_OUT);

/** Android 13 and later says by itself what was copied. */
const SAYS_COPIED = Platform.OS === 'android' && Number(Platform.Version) >= 33;

let now: { text: string; key: number } = { text: '', key: 0 };
let timer: ReturnType<typeof setTimeout> | undefined;
/** Open sheets cover the screen's own line, so the newest sheet says it instead. */
let hosts: symbol[] = [];
/** A sheet is open: nothing else may take the screen (shell/arrivals.tsx). */
export const sheetIsOpen = (): boolean => hosts.length > 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function say(text: string): void {
  clearTimeout(timer);
  now = { text, key: now.key + 1 };
  AccessibilityInfo.announceForAccessibility(text);
  timer = setTimeout(() => {
    now = { ...now, text: '' };
    tell();
  }, SHOWN_MS);
  tell();
}
/** Copies a link and says so. True when it was copied. */
export async function copyLink(
  url: string,
  words = 'Link copied',
): Promise<boolean> {
  const ok = await Clipboard.setStringAsync(url).catch(() => false);
  if (ok) buzz.done();
  if (!ok) say('We couldn’t copy it. Please try again.');
  else if (!SAYS_COPIED) say(words);
  return ok;
}

function Line({ id, above = 0 }: { id: symbol | null; above?: number }) {
  const t = useTheme();
  const shown = useSyncExternalStore(subscribe, () => now);
  const top = useSyncExternalStore(subscribe, () => hosts.at(-1) ?? null);
  const insets = useSafeAreaInsets();
  // An iPhone's bar is over its pages, and Android's is under them.
  const from =
    insets.bottom + (id || Platform.OS === 'android' ? 16 : 76) + above;
  const { height } = useReanimatedKeyboardAnimation();
  // Above the keyboard while there is one: a line about what was just typed is no use behind it.
  const clear = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.min(0, height.get() + from - 12) }],
  }));
  if (!shown.text || top !== id) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.place,
        { bottom: from, left: insets.left + 16, right: insets.right + 16 },
        clear,
      ]}
    >
      <Animated.View
        key={shown.key}
        entering={IN}
        exiting={OUT}
        style={
          Platform.OS === 'android'
            ? [styles.bar, { backgroundColor: t.ink }]
            : styles.toast
        }
      >
        {Platform.OS === 'android' ? (
          <Txt kind="small" color={t.ground}>
            {shown.text}
          </Txt>
        ) : (
          <Txt kind="small" weight={700} color={BRAND.white} center>
            {shown.text}
          </Txt>
        )}
      </Animated.View>
    </Animated.View>
  );
}
/** `above`: what stands at the end of the page, which it doesn't cover. */
export function Toasts({ above }: { above?: number }) {
  return <Line id={null} above={above} />;
}
export function ToastInside() {
  const [id] = useState(() => Symbol('sheet'));
  useEffect(() => {
    hosts = [...hosts, id];
    tell();
    return () => {
      hosts = hosts.filter((host) => host !== id);
      tell();
    };
  }, [id]);
  return <Line id={id} />;
}

const styles = StyleSheet.create({
  place: { position: 'absolute', alignItems: 'center' },
  // Google's: along the bottom, and its words from the left.
  bar: {
    alignSelf: 'stretch',
    maxWidth: 600,
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  toast: {
    maxWidth: 440,
    paddingVertical: 13,
    paddingHorizontal: 20,
    borderRadius: RADIUS.full,
    backgroundColor: BRAND.black,
    borderWidth: 1,
    borderColor: '#ffffff26',
  },
});
