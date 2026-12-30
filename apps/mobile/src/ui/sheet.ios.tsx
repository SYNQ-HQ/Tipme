import { usePathname } from 'expo-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import {
  initialWindowMetrics,
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { FormSheet } from 'react-native-screens/experimental';
import { Button, buzz, IconButton } from './press';
import { OnSheet, useTheme } from './theme';
import { ToastInside } from './toast';
import { readFrom, Txt, type TextHandle } from './type';

const SCREEN = initialWindowMetrics ?? {
  frame: { x: 0, y: 0, width: 0, height: 0 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};
/** How long the phone takes to put a sheet away, and a little more. */
const GONE_MS = 700;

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
  /** The tick that keeps what was changed. */
  done?: { label: string; onPress: () => void; disabled?: boolean };
  /** Where the tick would be: another way on, in words. */
  way?: { label: string; href: string; onPress?: () => void };
  /** The lower half of the screen, and the page above it as bright as before: what is chosen shows there. */
  half?: boolean;
  testID?: string;
}

/** How much of the screen a `half` sheet takes. */
export const HALF = 0.54;
const DETENTS = [HALF];

/**
 * The phone's own sheet, as tall as what is in it: pull it down, press outside or press the cross to leave.
 * The website's rules hold here (poster-sheet.tsx): `busy` (money or a change on its way) keeps it open until
 * the answer is back, and `held` has only its own button to leave by.
 */
export function Sheet({
  open,
  onClose,
  busy = false,
  held = false,
  onHeldDismiss,
  half = false,
  testID,
  ...inside
}: SheetProps) {
  const t = useTheme();
  // It belongs to the page it was opened on: a link that leads elsewhere must not leave it on top.
  const path = usePathname();
  const [openedOn, setOpenedOn] = useState(path);
  const [was, setWas] = useState(open);
  // Kept drawn while it slides away. Open always counts first: a late timer once took away a sheet that had
  // only just come up.
  const [leaving, setLeaving] = useState(false);
  if (open !== was) {
    setWas(open);
    setLeaving(!open);
    if (open) setOpenedOn(path);
  }
  const shown = open && path === openedOn;
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), GONE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  const heading = useRef<TextHandle>(null);
  const ask = useCallback(() => {
    if (busy) return;
    if (held) onHeldDismiss?.();
    else onClose();
  }, [busy, held, onHeldDismiss, onClose]);
  if (!open && !leaving) return null;
  return (
    <FormSheet
      isOpen={shown}
      detents={half ? DETENTS : 'fitToContents'}
      largestUndimmedDetentIndex={half ? 'last' : 'none'}
      prefersGrabberVisible={!busy && !held}
      preventNativeDismiss={busy || held}
      onNativeDismiss={onClose}
      onNativeDismissPrevented={() => {
        buzz.snap();
        ask();
      }}
      // A screen reader starts at the sheet's name, not behind it.
      onDidAppear={() => readFrom(heading.current)}
      nativeContainerStyle={{ backgroundColor: t.sheet }}
    >
      <GestureHandlerRootView style={half ? styles.fill : undefined}>
        {/* Its own measure of the screen: a page of the tabs counts the bar in, and a sheet covers it. */}
        <SafeAreaProvider
          initialMetrics={SCREEN}
          style={half ? styles.fill : styles.fit}
        >
          <KeyboardProvider>
            <OnSheet value>
              <SheetInside
                {...inside}
                heading={heading}
                half={half}
                testID={testID}
                busy={busy}
                onLeave={held ? null : ask}
                onEscape={ask}
              />
              {shown && <ToastInside />}
            </OnSheet>
          </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </FormSheet>
  );
}

/** Its top, what scrolls and its button: the same in a pane beside an iPad's page (pad/inspector.ios.tsx). */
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
  onEscape = onLeave ?? undefined,
  heading,
  pane = false,
}: Pick<
  SheetProps,
  'title' | 'children' | 'footer' | 'done' | 'way' | 'half' | 'testID'
> & {
  busy: boolean;
  onLeave: (() => void) | null;
  /** The Escape key, and VoiceOver's own way out. As its cross unless said otherwise. */
  onEscape?: () => void;
  heading: RefObject<TextHandle | null>;
  /** It is a part of the page, and not a sheet over it. */
  pane?: boolean;
}) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID={testID}
      accessibilityViewIsModal={!pane}
      onAccessibilityEscape={onEscape}
      style={
        half ? styles.fill : { maxHeight: height - SCREEN.insets.top - 10 }
      }
    >
      <View style={styles.top}>
        <View style={[styles.side, way ? styles.wide : null]}>
          {onLeave && (
            <IconButton flat={pane} icon="x" label="Close" onPress={onLeave} />
          )}
        </View>
        <Txt
          ref={heading}
          kind="sheet"
          color={t.sheetInk}
          center
          numberOfLines={2}
          accessibilityRole="header"
          style={styles.title}
        >
          {title}
        </Txt>
        <View style={[styles.side, styles.right, way ? styles.wide : null]}>
          {way && (
            <Button
              small
              kind="purple"
              label={way.label}
              href={way.href}
              onPress={way.onPress}
            />
          )}
          {done && !way && (
            <IconButton
              icon="check"
              label={done.label}
              onPress={done.onPress}
              disabled={busy || done.disabled}
              main={!done.disabled}
              flat={pane}
            />
          )}
        </View>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={[
          styles.body,
          { paddingBottom: footer ? 8 : 26 + insets.bottom },
        ]}
        style={styles.scroll}
      >
        {children}
      </ScrollView>
      {footer && (
        <View style={[styles.footer, { paddingBottom: 14 + insets.bottom }]}>
          {footer}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fit: { flex: 0 },
  fill: { flex: 1 },
  wide: { width: 104 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  side: { width: 44, minHeight: 44 },
  right: { alignItems: 'flex-end' },
  title: { flex: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 16 },
  footer: { paddingHorizontal: 16, paddingTop: 8 },
});
