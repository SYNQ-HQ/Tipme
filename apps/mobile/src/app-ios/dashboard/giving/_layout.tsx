import { Stack } from 'expo-router';
import { GivingPlace } from '~/giving/place';
import { useBar } from '~/shell/bars';

/** A sheet opened by a link has the organisation under it. */
export const unstable_settings = { anchor: '(tabs)' };

/** One organisation people give to: its own tabs, and what rises over them. */
export default function Giving() {
  return (
    <GivingPlace>
      <Stack screenOptions={useBar()}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="withdraw" options={RISES} />
        <Stack.Screen name="invite" options={RISES} />
        <Stack.Screen name="purpose" options={RISES} />
        <Stack.Screen name="branch" options={RISES} />
        <Stack.Screen name="look" options={RISES} />
      </Stack>
    </GivingPlace>
  );
}
const RISES = { presentation: 'modal', headerShown: false } as const;
