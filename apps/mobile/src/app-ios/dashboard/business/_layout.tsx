import { Stack } from 'expo-router';
import { BusinessPlace } from '~/business/place';
import { useBar } from '~/shell/bars';

/** A sheet opened by a link has the business under it. */
export const unstable_settings = { anchor: '(tabs)' };

/** One business: its own tabs, and what rises over them. */
export default function Business() {
  return (
    <BusinessPlace>
      <Stack screenOptions={useBar()}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="report" options={RISES} />
        <Stack.Screen name="free" options={RISES} />
        <Stack.Screen name="invite" options={RISES} />
        <Stack.Screen name="place" options={RISES} />
        <Stack.Screen name="withdraw" options={RISES} />
      </Stack>
    </BusinessPlace>
  );
}
const RISES = { presentation: 'modal', headerShown: false } as const;
