import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Arrivals } from '~/shell/arrivals';
import { Session, useShell } from '~/shell/session';
import { UnreadProvider } from '~/shell/unread';
import { useTheme } from '~/ui/theme';
import { FONT } from '~/ui/type';

/** Opened by a link, a screen still has Home under it: without it there is no back button and no way out. */
export const unstable_settings = { anchor: '(tabs)' };

export default function Dashboard() {
  return (
    <Session>
      <UnreadProvider>
        <Screens />
      </UnreadProvider>
    </Session>
  );
}

function Screens() {
  const t = useTheme();
  const still = useReducedMotion();
  const { profile } = useShell();
  const stack = (
    <Stack
      screenOptions={{
        // The phone's own bar and back gesture. On iOS 26 its buttons are Liquid Glass over the page; before
        // that, and on Android, a plain bar in the ground's colour.
        headerTransparent: Platform.OS === 'ios',
        headerStyle:
          Platform.OS === 'ios' ? undefined : { backgroundColor: t.ground },
        headerShadowVisible: false,
        headerTintColor: t.ink,
        headerTitleStyle: { fontFamily: FONT[700], color: t.ink },
        headerTitle: '',
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: t.ground },
        statusBarStyle: t.dark ? 'light' : 'dark',
        ...(still ? { animation: 'fade' } : {}),
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
  // A login with no page has no tips to tell of.
  return profile ? <Arrivals>{stack}</Arrivals> : stack;
}
