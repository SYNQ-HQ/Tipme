import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { opening } from '~/account/opening';
import { PreviewPassword } from '~/account/preview-password';
import { Release } from '~/shell/release';
import { useLetters } from '~/ui/fonts';
import { useTheme } from '~/ui/theme';

void SplashScreen.preventAutoHideAsync();

/** The iPhone's app. Light or dark is the phone's own choice, so nothing here sets it. */
export default function Root() {
  const t = useTheme();
  const ready = useLetters();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.ground);
  }, [t.ground]);
  // A test copy's password starts everything again, once it is taken.
  const [round, setRound] = useState(0);
  // The navigation's own idea of the page: its bars, their glass, and what a button in them is written in.
  const navigation = useMemo(() => {
    const base = t.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: t.ground,
        text: t.ink,
        primary: t.link,
      },
    };
  }, [t.dark, t.ground, t.ink, t.link]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider value={navigation}>
          <Release key={round}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: t.ground },
              }}
            >
              <Stack.Screen name="index" options={WHITE_CLOCK} />
              {/* The launch screen turns into it; after that it comes as any page out here does. */}
              <Stack.Screen
                name="start"
                options={() => ({
                  animation: opening.first ? 'none' : 'fade',
                  statusBarStyle: 'light',
                })}
              />
              {/* Signed in, there is no way back to signing in but signing out. */}
              <Stack.Screen
                name="dashboard"
                options={() => ({
                  gestureEnabled: false,
                  animation: opening.first ? 'none' : 'fade',
                  ...(opening.first ? WHITE_CLOCK : {}),
                })}
              />
            </Stack>
          </Release>
          <PreviewPassword onPassed={() => setRound((n) => n + 1)} />
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
/** From the launch screen's first moment: `Waiting` (shell/waiting.ios.tsx) gives it back. */
const WHITE_CLOCK = { statusBarStyle: 'light' } as const;
