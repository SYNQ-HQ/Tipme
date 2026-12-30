import { Stack } from 'expo-router';
import { useBar } from '~/shell/bars';

/** A page opened by a link has its tab's first page under it. */
export const unstable_settings = {
  home: { anchor: 'index' },
  gifts: { anchor: 'gifts/index' },
  codes: { anchor: 'codes/index' },
  page: { anchor: 'page/index' },
  find: { anchor: 'find' },
};

/** The pages of one tab. The bank is a flow, whose steps have bars of their own (shell/flow.ios.tsx). */
export default function Tab() {
  const bar = useBar();
  return (
    <Stack
      screenOptions={({ route }) => ({
        ...bar,
        headerShown: route.name !== 'page/bank',
      })}
    />
  );
}
