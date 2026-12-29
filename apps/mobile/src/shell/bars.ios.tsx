import { Stack } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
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
export function Pages() {
  return <Stack screenOptions={useBar()} />;
}

/** The pages of a sheet that covers the screen: the first is closed by its cross (ui/bar.ios.tsx). */
export function SheetPages({ children }: { children?: ReactNode }) {
  const t = useTheme();
  const bar = useBar();
  return (
    <Rises value>
      <OnSheet value>
        <Stack
          screenOptions={{ ...bar, contentStyle: { backgroundColor: t.sheet } }}
        >
          {children}
        </Stack>
      </OnSheet>
    </Rises>
  );
}
