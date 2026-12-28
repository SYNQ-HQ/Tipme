import '~/native/boot';
import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { Sheet } from '~/ui/sheet';

jest.mock('expo-router', () => ({
  ...jest.requireActual<object>('expo-router'),
  usePathname: () => '/dashboard/more',
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  initialWindowMetrics: {
    frame: { x: 0, y: 0, width: 402, height: 874 },
    insets: { top: 62, right: 0, bottom: 34, left: 0 },
  },
}));

test('a sheet over the bottom bar leaves the phone’s own margin, not the bar’s', async () => {
  const view = await render(
    // What a page of the bottom bar is told: the bar is part of its bottom edge.
    <SafeAreaInsetsContext.Provider
      value={{ top: 62, right: 0, bottom: 83, left: 0 }}
    >
      <Sheet open onClose={() => {}} title="Sign out?">
        <Text>Your page stays live.</Text>
      </Sheet>
    </SafeAreaInsetsContext.Provider>,
  );
  const drawn = JSON.stringify(view.toJSON());
  expect(drawn).toContain('"paddingBottom":60');
  expect(drawn).not.toContain('"paddingBottom":109');
});
