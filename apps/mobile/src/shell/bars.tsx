import { Stack } from 'expo-router';
import {
  useCallback,
  useMemo,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useReducedMotion } from 'react-native-reanimated';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { usePad, useRoom } from '~/pad/room';
import { Two, type Lasting } from '~/pad/two';
import { usePageWidth, WidthContext } from '~/pad/width';
import { GoesBack, Rises } from '~/ui/bar';
import { StandsOn } from '~/ui/stands-on';
import { RADIUS, useTheme } from '~/ui/theme';

type StackProps = ComponentProps<typeof Stack>;
type Options = Exclude<
  NonNullable<StackProps['screenOptions']>,
  (...args: never[]) => unknown
>;

/** Apple's; Android has no glass. */
export const GLASS = false;

/** Every page draws its own bar (ui/bar.tsx). How one page takes the place of another is the phone's own. */
export function useBar(): Options {
  const t = useTheme();
  const still = useReducedMotion();
  return {
    headerShown: false,
    contentStyle: { backgroundColor: t.ground },
    ...(still ? { animation: 'fade' } : {}),
  };
}

/**
 * What covers a place: up from the bottom on a phone, a box in the middle where there is room (`SheetPages` draws
 * it). `page`: it is one itself, and comes in as any page does.
 */
export function useRises(page = false): Options {
  const pad = usePad();
  const still = useReducedMotion();
  if (pad) return BOX;
  if (page) return PAGE;
  return still ? FADES : RISES;
}
const PAGE = { headerShown: false } as const;
const FADES = { headerShown: false, animation: 'fade' } as const;
const RISES = { headerShown: false, animation: 'slide_from_bottom' } as const;
const BOX = {
  headerShown: false,
  presentation: 'transparentModal',
  animation: 'fade',
  contentStyle: { backgroundColor: 'transparent' },
} as const;

/** The pages of one tab: they open over each other, and the tabs stay where they are. */
export function Pages({
  lasting = null,
}: {
  lasting?: Lasting | null;
  /** The name of a flow among them, whose steps have bars of their own: here every page has. */
  own?: string;
}) {
  const bar = useBar();
  const wide = useRoom() === 'wide';
  // The bar at the bottom of a phone is under these pages, not over them: they measure what is left.
  return (
    <SafeAreaProvider style={styles.clear}>
      <Two lasting={lasting} options={bar}>
        <Stack
          screenOptions={({ navigation, route }) => ({
            ...bar,
            // Chosen in the strip or in the list beside it, a page is simply there.
            ...(wide && isThere(navigation, route.key, lasting)
              ? { animation: 'none' }
              : {}),
          })}
        />
      </Two>
    </SafeAreaProvider>
  );
}
const isThere = (
  navigation: {
    getState: () => { routes: { key: string; name: string }[] } | undefined;
  },
  key: string | undefined,
  lasting: Lasting | null,
) => {
  const routes = navigation.getState()?.routes ?? [];
  const found = routes.findIndex((one) => one.key === key);
  // Asked about before the tab has it: it comes after the rest.
  const at = found < 0 ? routes.length : found;
  const before = routes[at - 1]?.name;
  return at < 2 || (before !== undefined && lasting?.pages.includes(before));
};

/**
 * The pages of what covers a place: the first is closed by its cross (ui/bar.tsx). `lasting`: they are a place
 * themselves, gone back from as any page; on a tablet they have the strip and that list beside them.
 */
export function SheetPages({
  children,
  lasting = null,
}: {
  children?: ReactNode;
  lasting?: Lasting | null;
}) {
  const pad = usePad();
  const place = lasting !== null;
  const box = pad && !place;
  const leave = useRef<(() => void) | null>(null);
  const told = useCallback((now: (() => void) | null) => {
    leave.current = now;
  }, []);
  return (
    <Rises value={pad && place ? null : told}>
      <GoesBack value={place}>
        <View testID="sheet-pages" style={styles.fill}>
          <Box on={box} onLeave={() => leave.current?.()}>
            <Inside lasting={lasting}>{children}</Inside>
          </Box>
        </View>
      </GoesBack>
    </Rises>
  );
}
function Inside({
  children,
  lasting = null,
}: ComponentProps<typeof SheetPages>) {
  const bar = useBar();
  const wide = useRoom() === 'wide';
  return (
    <Two lasting={lasting} options={bar}>
      <Stack
        screenOptions={({ navigation, route }) => ({
          ...bar,
          ...(wide && lasting && isThere(navigation, route.key, lasting)
            ? { animation: 'none' }
            : {}),
        })}
      >
        {children}
      </Stack>
    </Two>
  );
}

/** One page or flow that covers a place, with no pages after it at addresses of their own: a withdrawal, an invite. */
export function Raised({ children }: { children: ReactNode }) {
  const pad = usePad();
  const leave = useRef<(() => void) | null>(null);
  const told = useCallback((now: (() => void) | null) => {
    leave.current = now;
  }, []);
  return (
    <Rises value={pad ? told : null}>
      <Box on={pad} onLeave={() => leave.current?.()}>
        {children}
      </Box>
    </Rises>
  );
}

/** Google's widest for a question that is a page long, and as tall as one needs. */
const WIDE = 560;
const TALL = 680;

/**
 * Around pages that have room to spare: a box over what was there, above the keyboard. Where there is none it is
 * nothing but what holds them, so that nothing typed goes when a window is pulled or a phone unfolded.
 */
function Box({
  on,
  onLeave,
  children,
}: {
  on: boolean;
  onLeave: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const around = usePageWidth();
  const { top, bottom } = useSafeAreaInsets();
  const wide = Math.min(WIDE, width - 48);
  const room = useMemo(
    () => ({ paddingTop: top + 12, paddingBottom: bottom + 12 }),
    [top, bottom],
  );
  return (
    <KeyboardAvoidingView
      behavior="padding"
      enabled={on}
      style={[styles.fill, on ? [styles.middle, room] : null]}
    >
      {on && (
        <Pressable
          testID="beside-box"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onPress={onLeave}
          style={[StyleSheet.absoluteFill, styles.dim]}
        />
      )}
      <View
        testID={on ? 'box' : undefined}
        accessibilityViewIsModal={on}
        style={
          on
            ? [styles.box, { width: wide, backgroundColor: t.high }]
            : styles.fill
        }
      >
        <StandsOn value={on ? 'box' : null}>
          <WidthContext value={on ? null : around}>
            <SafeAreaProvider style={styles.clear}>{children}</SafeAreaProvider>
          </WidthContext>
        </StandsOn>
      </View>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  clear: { flex: 1, backgroundColor: 'transparent' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: '#00000052' },
  box: {
    flexShrink: 1,
    height: TALL,
    borderRadius: RADIUS.sheet,
    overflow: 'hidden',
  },
});
