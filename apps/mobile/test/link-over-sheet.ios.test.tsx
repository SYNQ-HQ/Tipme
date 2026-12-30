import '~/native/boot';
import { router } from 'expo-router';
import { act, waitFor } from '@testing-library/react-native';
import { redirectSystemPath } from '../src/app-ios/+native-intent';
import { open } from './open';

/** A link tapped in another app while a sheet is up: a sheet never stands on another. */

const tapped = (path: string) =>
  redirectSystemPath({
    path: `https://www.usetipme.xyz${path}`,
    initial: false,
  });

test('a link to a withdrawal takes the place of the account sheet', async () => {
  const screen = await open('/dashboard/pro');
  await screen.findByText(/^You’re on Pro/);
  let left = 'unanswered';
  await act(async () => {
    left = tapped('/dashboard/withdraw');
  });
  // Nothing is left for the router to open on top.
  expect(left).toBe('');
  await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
  await act(async () => router.back());
  expect(screen).toHavePathname('/dashboard');
});

test('with only the tabs on screen, the router opens it as any other link', async () => {
  await open('/dashboard');
  expect(tapped('/dashboard/withdraw')).toBe('/dashboard/withdraw');
});
