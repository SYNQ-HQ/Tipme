import {
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/manrope';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { demoOn, subscribeDemo } from '~/demo/mode';
import { Release } from '~/shell/release';
import { useTheme } from '~/ui/theme';

void SplashScreen.preventAutoHideAsync();

export default function Root() {
  const t = useTheme();
  const [loaded, failed] = useFonts({
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  // A font that didn't load is no reason to keep someone from their money: the phone's own stands in.
  const ready = loaded || failed !== null;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  // The look chosen in Settings is the app's own, so the system's glass, menus and keyboard follow it.
  useEffect(() => {
    Appearance.setColorScheme(t.dark ? 'dark' : 'light');
    void SystemUI.setBackgroundColorAsync(t.ground);
  }, [t.dark, t.ground]);
  // Going in or out of the demo starts everything again: nothing read as one is shown as the other.
  const demo = useSyncExternalStore(subscribeDemo, demoOn);
  // The navigation's own idea of light and dark: its bars, their glass and the clock above them.
  const navigation = useMemo(() => {
    const base = t.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, background: t.ground, text: t.ink },
    };
  }, [t.dark, t.ground, t.ink]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider value={navigation}>
          <Release key={demo ? 'demo' : 'real'}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: t.ground },
                statusBarStyle: t.dark ? 'light' : 'dark',
                animation: 'fade',
              }}
            />
          </Release>
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
