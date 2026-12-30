import { Stack, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { opening } from '~/account/opening';
import { standAt } from '~/native/go';
import { usePad } from '~/pad/room';
import { Arrivals } from '~/shell/arrivals';
import { useBar } from '~/shell/bars';
import { Session, useShell } from '~/shell/session';
import { UnreadProvider } from '~/shell/unread';

/** Opened by a link, a page still has the tabs under it: without them there is no way out. */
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

/** The tabs; what covers them from below (your account, a withdrawal); and the other places you run. */
function Screens() {
  const { profile } = useShell();
  const pad = usePad();
  const rises = pad ? CENTRED : RISES;
  const segments = useSegments() as string[];
  // The person's own: a business has tabs too.
  const tabs = segments[1] === '(tabs)';
  // Its own sheets, or the one that adds a place: what they open takes their place.
  const account = segments.includes('(account)') || segments.includes('(new)');
  useEffect(() => standAt(tabs, account), [tabs, account]);
  // Straight to Home: the first screen, after signing out, has nothing left to open out of.
  useEffect(() => {
    opening.first = false;
  }, []);
  const stack = (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={useBar()}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(account)" options={pad ? BESIDE : RISES} />
        <Stack.Screen name="withdraw" options={rises} />
        <Stack.Screen name="studio" options={pad ? WHOLE : RISES} />
        <Stack.Screen name="report-note" options={rises} />
        <Stack.Screen name="dev/[what]" options={rises} />
        <Stack.Screen name="business" options={PLACE} />
        <Stack.Screen name="giving" options={PLACE} />
        <Stack.Screen name="(new)" options={rises} />
        <Stack.Screen name="welcome" options={ALONE} />
      </Stack>
    </>
  );
  // A login with no page has no tips to tell of.
  return profile ? <Arrivals>{stack}</Arrivals> : stack;
}
const RISES = { presentation: 'modal', headerShown: false } as const;
/** On an iPad a sheet stands in the middle, over the page it came from. */
const CENTRED = { presentation: 'formSheet', headerShown: false } as const;
/** On an iPad, a page being designed has all of it. */
const WHOLE = { presentation: 'fullScreenModal', headerShown: false } as const;
/** On an iPad the account is a place in the sidebar, not a sheet. */
const BESIDE = {
  presentation: 'card',
  animation: 'none',
  headerShown: false,
  gestureEnabled: false,
} as const;
/** Another place, not a page further in: it is changed for this one, and left the same way, by the account. */
const PLACE = {
  animation: 'fade',
  headerShown: false,
  gestureEnabled: false,
} as const;
/** Its pages have their own bars, and it is left by its own buttons. */
const ALONE = { headerShown: false, gestureEnabled: false } as const;
