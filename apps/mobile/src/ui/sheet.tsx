import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'expo-router';
import {
  Modal,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import {
  KeyboardAwareScrollView,
  KeyboardProvider,
} from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  Extrapolation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  initialWindowMetrics,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { buzz, IconButton } from './press';
import { RADIUS, useTheme, useWide } from './theme';
import { ToastInside } from './toast';
import { readFrom, Txt, type TextHandle } from './type';

const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

/** Where a flick was going, had it kept slowing down. */
function project(velocity: number) {
  'worklet';
  return ((velocity / 1000) * 0.998) / (1 - 0.998);
}

/**
 * The one sheet: up from the bottom on a phone, in the middle where there's room. White, because
 * something is changed in it. Pull it down, press outside or press Close to leave. The website's rules
 * (poster-sheet.tsx) hold here: `busy` (money or a change on its way) keeps it open until the answer is
 * back, and `held` has only its own button to leave by.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  busy = false,
  held = false,
  onHeldDismiss,
  footer,
  testID,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  busy?: boolean;
  held?: boolean;
  onHeldDismiss?: () => void;
  /** Stays in sight under what scrolls: the one thing to press. */
  footer?: ReactNode;
  testID?: string;
}) {
  // Kept on screen while it slides away.
  const [mounted, setMounted] = useState(open);
  // It belongs to the page it was opened on: a link that leads elsewhere must not leave it on top.
  const path = usePathname();
  const [openedOn, setOpenedOn] = useState(path);
  if (open && !mounted) {
    setMounted(true);
    setOpenedOn(path);
  }
  if (!mounted) return null;
  return (
    <Modal
      transparent
      visible={path === openedOn}
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={() => {
        if (busy) return;
        if (held) onHeldDismiss?.();
        else onClose();
      }}
    >
      <GestureHandlerRootView style={styles.fill}>
        {/* Its own measure of the screen: a page of the bottom bar counts the bar in, and a sheet covers it. */}
        <SafeAreaProvider initialMetrics={initialWindowMetrics ?? undefined}>
          <KeyboardProvider>
            <SheetBody
              open={open}
              onClose={onClose}
              onGone={() => setMounted(false)}
              title={title}
              busy={busy}
              held={held}
              onHeldDismiss={onHeldDismiss}
              footer={footer}
              testID={testID}
            >
              {children}
            </SheetBody>
            <ToastInside />
          </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}

function SheetBody({
  open,
  onClose,
  onGone,
  title,
  children,
  busy,
  held,
  onHeldDismiss,
  footer,
  testID,
}: {
  open: boolean;
  onClose: () => void;
  onGone: () => void;
  title: string;
  children: ReactNode;
  busy: boolean;
  held: boolean;
  onHeldDismiss?: () => void;
  footer?: ReactNode;
  testID?: string;
}) {
  const t = useTheme();
  const wide = useWide();
  const still = useReducedMotion();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  /** 0: in place; `height`: below the screen. */
  const y = useSharedValue(height);
  const from = useSharedValue(0);
  const heading = useRef<TextHandle>(null);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  const left = useCallback(() => gone.current(), []);

  useEffect(() => {
    if (open) {
      y.set(
        still
          ? withTiming(0, { duration: 1 })
          : withSpring(0, { duration: 300, dampingRatio: 1 }),
      );
      // A screen reader starts at the sheet's name, not behind it.
      const timer = setTimeout(() => readFrom(heading.current), 350);
      return () => clearTimeout(timer);
    }
    y.set(
      withTiming(
        height,
        { duration: still ? 1 : 220, easing: EASE_SHEET },
        (finished) => {
          if (finished) scheduleOnRN(left);
        },
      ),
    );
    // Should the animation be cut short (the app sent to the back), the sheet still goes.
    const timer = setTimeout(left, 400);
    return () => clearTimeout(timer);
  }, [open, still, height, y, left]);

  const ask = useCallback(() => {
    if (busy) return;
    if (held) onHeldDismiss?.();
    else onClose();
  }, [busy, held, onHeldDismiss, onClose]);

  const locked = busy || held;
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(y);
          from.set(y.get());
        })
        .onUpdate((e) => {
          const next = from.get() + e.translationY;
          // Down is free unless it must stay; up, or held, it resists.
          const resist = (over: number) =>
            (over * 0.55 * height) / (height + 0.55 * Math.abs(over));
          y.set(next < 0 || locked ? resist(next) * (locked ? 0.4 : 1) : next);
        })
        .onEnd((e) => {
          const leaving =
            !locked && y.get() + project(e.velocityY) > height * 0.28;
          if (leaving) scheduleOnRN(ask);
          else {
            y.set(
              withSpring(0, {
                duration: 300,
                dampingRatio: 0.8,
                velocity: e.velocityY,
              }),
            );
            scheduleOnRN(buzz.snap);
            if (locked) scheduleOnRN(ask);
          }
        }),
    [y, from, height, locked, ask],
  );

  const sheetMoves = useAnimatedStyle(() => ({
    transform: [{ translateY: y.get() }],
  }));
  const behind = useAnimatedStyle(() => ({
    opacity: interpolate(
      y.get(),
      [0, height * 0.6],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));

  return (
    <View style={[styles.fill, wide ? styles.middle : styles.bottom]}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.shade, behind]}>
        <Pressable
          style={styles.fill}
          onPress={ask}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      </Animated.View>
      <Animated.View
        testID={testID}
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: t.sheet,
            maxHeight: height * 0.92 - (wide ? 0 : insets.top * 0.3),
          },
          wide ? styles.dialog : null,
          sheetMoves,
        ]}
      >
        <GestureDetector gesture={pan}>
          <View>
            {!wide && (
              <View style={[styles.grab, { backgroundColor: t.sheetLine }]} />
            )}
            <View style={styles.top}>
              <Txt
                ref={heading}
                kind="sheet"
                color={t.sheetInk}
                accessibilityRole="header"
                style={styles.title}
              >
                {title}
              </Txt>
              {!held && (
                <IconButton icon="x" label="Close" on="sheet" onPress={ask} />
              )}
            </View>
          </View>
        </GestureDetector>
        <KeyboardAwareScrollView
          // Room for the button that follows what is being typed.
          bottomOffset={100}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={[
            styles.body,
            { paddingBottom: footer ? 8 : 26 + (wide ? 0 : insets.bottom) },
          ]}
          style={styles.scroll}
        >
          {children}
        </KeyboardAwareScrollView>
        {footer && (
          <View
            style={[
              styles.footer,
              { paddingBottom: 14 + (wide ? 0 : insets.bottom) },
            ]}
          >
            {footer}
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bottom: { justifyContent: 'flex-end' },
  middle: { justifyContent: 'center', alignItems: 'center' },
  shade: { backgroundColor: '#0b0b0b8c' },
  sheet: {
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  dialog: { width: 440, borderRadius: RADIUS.sheet },
  grab: {
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    marginTop: 8,
    marginBottom: -8,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 22,
    paddingHorizontal: 24,
    paddingBottom: 6,
  },
  title: { flex: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 24 },
  footer: { paddingHorizontal: 24, paddingTop: 8 },
});
