import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { DEMO_REFUSED } from '~/demo/mode';
import { buzz } from './press';
import { BRAND, RADIUS } from './theme';
import { Txt } from './type';

/** A short line at the bottom of the screen, gone after a few seconds ("Link copied"), and read out. */
const SHOWN_MS = 3200;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const IN = FadeInDown.duration(300).easing(EASE_OUT);
const OUT = FadeOutDown.duration(250).easing(EASE_OUT);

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
  say(ok ? words : 'We couldn’t copy it. Please try again.');
  return ok;
}

function Line({ id }: { id: symbol | null }) {
  const shown = useSyncExternalStore(subscribe, () => now);
  const top = useSyncExternalStore(subscribe, () => hosts.at(-1) ?? null);
  const insets = useSafeAreaInsets();
  const from = insets.bottom + (id ? 16 : 76);
  const { height } = useReanimatedKeyboardAnimation();
  // Above the keyboard while there is one: a line about what was just typed is no use behind it.
  const above = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.min(0, height.get() + from - 12) }],
  }));
  if (!shown.text || top !== id) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.place,
        { bottom: from, left: insets.left + 16, right: insets.right + 16 },
        above,
      ]}
    >
      <Animated.View
        key={shown.key}
        entering={IN}
        exiting={OUT}
        style={styles.toast}
      >
        <Txt kind="small" weight={700} color={BRAND.white} center>
          {shown.text}
        </Txt>
      </Animated.View>
    </Animated.View>
  );
}
export function Toasts() {
  useEffect(() => {
    const refused = () => say('This is the demo, so nothing was saved.');
    window.addEventListener(DEMO_REFUSED, refused);
    return () => window.removeEventListener(DEMO_REFUSED, refused);
  }, []);
  return <Line id={null} />;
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
