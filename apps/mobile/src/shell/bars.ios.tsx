import { Stack } from 'expo-router';
import {
  useCallback,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { usePad } from '~/pad/room';
import { Two, type Lasting } from '~/pad/two';
import { Rises } from '~/ui/bar';
import { OnSheet, useTheme } from '~/ui/theme';

type StackProps = ComponentProps<typeof Stack>;
type Options = Exclude<
  NonNullable<StackProps['screenOptions']>,
  (...args: never[]) => unknown
>;

/** iOS 26 and later draws its bars in glass itself. */
export const GLASS = Number.parseInt(String(Platform.Version), 10) >= 26;

/**
 * The phone's own bar, with its back gesture: a large name that shrinks as the page scrolls, and glass
 * buttons over the page (a frosted bar before iOS 26).
 */
export function useBar(): Options {
  const t = useTheme();
  const still = useReducedMotion();
  return {
    headerTransparent: true,
    headerBlurEffect: GLASS ? undefined : 'systemChromeMaterial',
    headerShadowVisible: false,
    headerLargeTitleShadowVisible: false,
    headerTintColor: t.ink,
    headerTitle: '',
    headerBackButtonDisplayMode: 'minimal',
    contentStyle: { backgroundColor: t.ground },
    ...(still ? { animation: 'fade' } : {}),
  };
}

/** What covers a place from below: on an iPad it stands in the middle, over the page it came from. */
export const useRises = (_page = false) => (usePad() ? CENTRED : RISES);
const RISES = { presentation: 'modal', headerShown: false } as const;
const CENTRED = { presentation: 'formSheet', headerShown: false } as const;

/** The pages of one tab: they open over each other, and the tabs stay where they are. */
export function Pages({
  lasting = null,
  own,
}: {
  lasting?: Lasting | null;
  /** The name of a flow among them, whose steps have bars of their own (shell/flow.ios.tsx). */
  own?: string;
}) {
  const bar = useBar();
  const pad = usePad();
  return (
    <Two lasting={lasting} options={bar}>
      <Stack
        screenOptions={({ navigation, route }) => ({
          ...bar,
          headerShown: route.name !== own,
          // Chosen in the sidebar or in the list beside it, a page is simply there.
          ...(pad && isThere(navigation, route.key, lasting)
            ? { animation: 'none' }
            : {}),
        })}
      />
    </Two>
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

/** One page or flow that covers a place: the phone's own sheet has all there is to it. */
export const Raised = ({ children }: { children: ReactNode }) => children;

/**
 * The pages of a sheet that covers the screen: the first is closed by its cross (ui/bar.ios.tsx). `lasting`: on
 * an iPad they are a place with the sidebar and that list beside it, and nothing closes them.
 */
export function SheetPages({
  children,
  lasting = null,
}: {
  children?: ReactNode;
  lasting?: Lasting | null;
}) {
  const t = useTheme();
  const bar = useBar();
  const sheet = !(usePad() && lasting);
  const leave = useRef<(() => void) | null>(null);
  const told = useCallback((now: (() => void) | null) => {
    leave.current = now;
  }, []);
  return (
    <Rises value={sheet ? told : null}>
      <OnSheet value={sheet}>
        <View
          testID="sheet-pages"
          style={styles.fill}
          onAccessibilityEscape={() => leave.current?.()}
        >
          <Two lasting={lasting} options={bar}>
            <Stack
              screenOptions={({ navigation, route }) => ({
                ...bar,
                ...(!sheet && isThere(navigation, route.key, lasting)
                  ? { animation: 'none' }
                  : {}),
                contentStyle: { backgroundColor: sheet ? t.sheet : t.ground },
              })}
            >
              {children}
            </Stack>
          </Two>
        </View>
      </OnSheet>
    </Rises>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
