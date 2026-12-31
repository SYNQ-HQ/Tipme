import { usePathname } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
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
import { Icon } from './icon';
import { afterPad, padGone } from './pad-gone';
import { buzz, Press } from './press';
import { StandsOn } from './stands-on';
import { RADIUS, TAP, useTheme } from './theme';
import { ToastInside } from './toast';
import { readFrom, Txt, type TextHandle } from './type';

const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);
/** Google's widest. */
const MOST = 640;

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  busy?: boolean;
  held?: boolean;
  onHeldDismiss?: () => void;
  /** Stays in sight under what scrolls: the one thing to press. */
  footer?: ReactNode;
  /** What keeps what was changed, at the right: a tick for "Done", and words for anything else. */
  done?: { label: string; onPress: () => void; disabled?: boolean };
  /** In its place: another way on. */
  way?: { label: string; href: string; onPress?: () => void };
  /** The lower half of the screen, and the page above it as bright as before: what is chosen shows there. */
  half?: boolean;
  testID?: string;
}

/** How much of the screen a `half` sheet takes. */
export const HALF = 0.54;

/** Where a flick was going, had it kept slowing down. */
function project(velocity: number) {
  'worklet';
  return ((velocity / 1000) * 0.998) / (1 - 0.998);
}

/**
 * The one sheet: up from the bottom, over the page. Pull it down, press outside or go back to leave. Drawn by the
 * app: Google's own can't be told to stay. The website's rules hold here (poster-sheet.tsx): `busy` (money or a
 * change on its way) keeps it open until the answer is back, and `held` has only its own button to leave by.
 */
export function Sheet({
  open,
  onClose,
  busy = false,
  held = false,
  onHeldDismiss,
  half = false,
  ...inside
}: SheetProps) {
  // Kept on screen while it slides away.
  const [mounted, setMounted] = useState(open);
  // It belongs to the page it was opened on: a link that leads elsewhere must not leave it on top.
  const path = usePathname();
  const [openedOn, setOpenedOn] = useState(path);
  if (open && !mounted) {
    setMounted(true);
    setOpenedOn(path);
  }
  const ask = useCallback(() => {
    if (busy) return;
    if (held) onHeldDismiss?.();
    else onClose();
  }, [busy, held, onHeldDismiss, onClose]);
  if (!mounted) return null;
  return (
    <Modal
      transparent
      visible={path === openedOn}
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={ask}
    >
      <GestureHandlerRootView style={styles.fill}>
        {/* Its own measure of the screen: a page of the bottom bar counts the bar in, and a sheet covers it. */}
        <SafeAreaProvider initialMetrics={initialWindowMetrics ?? undefined}>
          <StandsOn value="sheet">
            <Body
              {...inside}
              open={open}
              onGone={() => setMounted(false)}
              half={half}
              busy={busy}
              held={held}
              ask={ask}
            />
            <ToastInside />
          </StandsOn>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}

function Body({
  open,
  onGone,
  half,
  busy,
  held,
  ask,
  testID,
  ...inside
}: Omit<SheetProps, 'onClose' | 'onHeldDismiss' | 'half' | 'busy' | 'held'> & {
  onGone: () => void;
  half: boolean;
  busy: boolean;
  held: boolean;
  ask: () => void;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  /** 0: in place; `height`: below the screen. */
  const y = useSharedValue(height);
  const from = useSharedValue(0);
  const heading = useRef<TextHandle>(null);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  const left = useCallback(() => afterPad(() => gone.current()), []);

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
    void padGone();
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

  const moves = useAnimatedStyle(() => ({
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
    <View style={styles.bottom}>
      <Animated.View
        style={[StyleSheet.absoluteFill, half ? null : styles.dim, behind]}
      >
        <Pressable
          style={styles.fill}
          onPress={ask}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          {
            backgroundColor: t.sheet,
            width: Math.min(width, MOST),
            maxHeight: height - insets.top - 24,
          },
          half ? { height: height * HALF } : null,
          moves,
        ]}
      >
        <SheetInside
          {...inside}
          testID={testID}
          half={half}
          busy={busy}
          onLeave={held ? null : ask}
          heading={heading}
          // The top of it is what a finger pulls.
          grip={(top) => <GestureDetector gesture={pan}>{top}</GestureDetector>}
        />
      </Animated.View>
    </View>
  );
}

/** Its top, what scrolls and its button: the same in a pane beside a tablet's page (pad/inspector.tsx). */
export function SheetInside({
  title,
  children,
  footer,
  done,
  way,
  half,
  testID,
  busy,
  onLeave,
  heading,
  pane = false,
  grip = (top) => top,
}: Pick<
  SheetProps,
  'title' | 'children' | 'footer' | 'done' | 'way' | 'half' | 'testID'
> & {
  busy: boolean;
  onLeave: (() => void) | null;
  onEscape?: () => void;
  heading: RefObject<TextHandle | null>;
  /** It is a part of the page, and not a sheet over it. */
  pane?: boolean;
  grip?: (top: ReactNode) => ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const act = way ?? done;
  const off = Boolean(done && !way && (busy || done.disabled));
  return (
    <View
      testID={testID}
      accessibilityViewIsModal={!pane}
      style={half ? styles.fill : styles.shrink}
    >
      {grip(
        <View collapsable={false}>
          {!pane && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              disabled={!onLeave}
              accessibilityElementsHidden={!onLeave}
              importantForAccessibility={
                onLeave ? 'yes' : 'no-hide-descendants'
              }
              onPress={onLeave ?? undefined}
              style={styles.grab}
            >
              <View style={[styles.handle, { backgroundColor: t.cardQuiet }]} />
            </Pressable>
          )}
          <View style={[styles.top, pane ? styles.paneTop : null]}>
            <Txt
              ref={heading}
              kind="sheet"
              color={t.sheetInk}
              accessibilityRole="header"
              style={styles.fill}
            >
              {title}
            </Txt>
            {act && (
              <Press
                href={way?.href}
                onPress={act.onPress}
                disabled={off}
                accessibilityLabel={act.label}
                accessibilityState={{ disabled: off }}
                ripple={t.link}
                style={styles.done}
              >
                {act.label === 'Done' ? (
                  <Icon
                    name="check"
                    size={24}
                    color={off ? t.cardQuiet : t.link}
                  />
                ) : (
                  <Txt
                    kind="card"
                    color={off ? t.cardQuiet : t.link}
                    maxFontSizeMultiplier={1.3}
                  >
                    {act.label}
                  </Txt>
                )}
              </Press>
            )}
          </View>
        </View>,
      )}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.body,
          { paddingBottom: footer ? 8 : 24 + insets.bottom },
        ]}
        style={styles.scroll}
      >
        {children}
      </ScrollView>
      {footer && (
        <View style={[styles.footer, { paddingBottom: 16 + insets.bottom }]}>
          {footer}
        </View>
      )}
      {!pane && <PadUnder />}
    </View>
  );
}

/** What the number pad covers of a sheet, under all that is in it: the sheet stands on the pad, its button too. */
function PadUnder() {
  const insets = useSafeAreaInsets();
  const { height } = useReanimatedKeyboardAnimation();
  const room = useAnimatedStyle(() => ({
    height: Math.max(0, -height.get() - insets.bottom),
  }));
  return <Animated.View testID="sheet-pad" style={room} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  bottom: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  dim: { backgroundColor: '#00000052' },
  sheet: {
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    overflow: 'hidden',
    elevation: 1,
  },
  grab: {
    alignSelf: 'center',
    width: 96,
    height: TAP - 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: { width: 32, height: 4, borderRadius: 2, opacity: 0.4 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: TAP,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  paneTop: { marginTop: 8 },
  done: {
    minHeight: TAP,
    minWidth: TAP,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginRight: -8,
    borderRadius: RADIUS.full,
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 16 },
  footer: { paddingHorizontal: 16, paddingTop: 8 },
});
