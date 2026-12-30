import { Stack } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Platform } from 'react-native';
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

/** The pages of one tab: they open over each other, and the tabs stay where they are. */
export function Pages({ lasting = null }: { lasting?: Lasting | null }) {
  const bar = useBar();
  const pad = usePad();
  return (
    <Two lasting={lasting} options={bar}>
      <Stack
        screenOptions={({ navigation, route }) => ({
          ...bar,
          // Chosen in the sidebar or in the list beside it, a page is simply there.
          ...(pad && depth(navigation, route.key) < 2
            ? { animation: 'none' }
            : {}),
        })}
      />
    </Two>
  );
}
const depth = (
  navigation: { getState: () => { routes: { key: string }[] } | undefined },
  key: string | undefined,
) => navigation.getState()?.routes.findIndex((one) => one.key === key) ?? 0;

/**
 * The pages of a sheet that covers the screen: the first is closed by its cross (ui/bar.ios.tsx). `place`: on an
 * iPad they are a place with the sidebar beside it, and nothing closes them.
 */
export function SheetPages({
  children,
  place = false,
}: {
  children?: ReactNode;
  place?: boolean;
}) {
  const t = useTheme();
  const bar = useBar();
  const sheet = !(usePad() && place);
  return (
    <Rises value={sheet}>
      <OnSheet value={sheet}>
        <Stack
          screenOptions={{
            ...bar,
            contentStyle: { backgroundColor: sheet ? t.sheet : t.ground },
          }}
        >
          {children}
        </Stack>
      </OnSheet>
    </Rises>
  );
}
