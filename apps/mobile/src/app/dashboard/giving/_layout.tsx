import { Stack } from 'expo-router';
import { GivingPlace } from '~/giving/place';
import { usePad } from '~/pad/room';
import { useBar, useRises } from '~/shell/bars';

/** A sheet opened by a link has the organisation under it. */
export const unstable_settings = { anchor: '(tabs)' };

/** One organisation people give to: its own tabs, and what rises over them. */
export default function Giving() {
  const rises = useRises();
  const pad = usePad();
  return (
    <GivingPlace>
      <Stack screenOptions={useBar()}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="withdraw" options={rises} />
        <Stack.Screen name="invite" options={rises} />
        <Stack.Screen name="purpose" options={rises} />
        <Stack.Screen name="branch" options={rises} />
        <Stack.Screen name="look" options={pad ? WHOLE : rises} />
      </Stack>
    </GivingPlace>
  );
}
/** On an iPad, a page being designed has all of it. */
const WHOLE = { presentation: 'fullScreenModal', headerShown: false } as const;
