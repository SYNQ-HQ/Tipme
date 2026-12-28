import '~/native/boot';
import { router } from 'expo-router';
import { act } from '@testing-library/react-native';
import { open } from './open';

test('a link that starts the app still has Home under it, so there is a way back', async () => {
  const screen = await open('/dashboard/pro');
  await screen.findByText('What’s in Pro');
  expect(router.canGoBack()).toBe(true);
  await act(async () => router.back());
  expect(screen).toHavePathname('/dashboard');
});
