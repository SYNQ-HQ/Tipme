import { Stack } from 'expo-router';
import { BusinessPlace } from '~/business/place';
import { useBar, useRises } from '~/shell/bars';

/** A sheet opened by a link has the business under it. */
export const unstable_settings = { anchor: '(tabs)' };

/** One business: its own tabs, and what rises over them. */
export default function Business() {
  const rises = useRises();
  return (
    <BusinessPlace>
      <Stack screenOptions={useBar()}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="report" options={rises} />
        <Stack.Screen name="free" options={rises} />
        <Stack.Screen name="invite" options={rises} />
        <Stack.Screen name="place" options={rises} />
        <Stack.Screen name="withdraw" options={rises} />
      </Stack>
    </BusinessPlace>
  );
}
