import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { opening } from '~/account/opening';
import { PreviewPassword } from '~/account/preview-password';
import { isLocked, wakeLock } from '~/lock/lock';
import { usePad } from '~/pad/room';
import { wearLook } from '~/shell/look';
import { Release } from '~/shell/release';
import { lettersReady } from '~/shell/splash';
import { Asks } from '~/ui/ask';
import { plainClock } from '~/ui/clock';
import { useLetters } from '~/ui/fonts';
import { useTheme } from '~/ui/theme';

void SplashScreen.preventAutoHideAsync();
wearLook();
wakeLock();

/** The whole app. Light or dark is the phone's own, unless Account says otherwise (shell/look.ts). */
export default function Root() {
  const t = useTheme();
  const ready = useLetters();
  useEffect(() => {
    if (ready) lettersReady();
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
  const pad = usePad();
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
              {/* On an iPad the purple is in the same place on each of them, so they fade into one another. */}
              {QUESTIONS.map((name) => (
                <Stack.Screen
                  key={name}
                  name={name}
                  options={pad ? FADES : undefined}
                />
              ))}
              {/* Signed in, there is no way back to signing in but signing out. */}
              <Stack.Screen
                name="dashboard"
                options={() => ({
                  gestureEnabled: false,
                  animation: opening.first ? 'none' : 'fade',
                  ...(!opening.first
                    ? {}
                    : isLocked()
                      ? { statusBarStyle: plainClock(t.dark) }
                      : WHITE_CLOCK),
                })}
              />
            </Stack>
          </Release>
          <PreviewPassword onPassed={() => setRound((n) => n + 1)} />
          <Asks />
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
const QUESTIONS = ['sign-in', 'sign-up/index', 'sign-up/claim', 'recover'];
const FADES = { animation: 'fade' } as const;
/**
 * From the launch screen's first moment: `Waiting` (shell/waiting.tsx) gives it back. Not when TipMe opens locked:
 * that page is light, and on Android its own window copies the clock of the one under it as it opens (lock/cover.tsx).
 */
const WHITE_CLOCK = { statusBarStyle: 'light' } as const;
