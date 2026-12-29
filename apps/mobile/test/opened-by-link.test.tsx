import '~/native/boot';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { act, fireEvent } from '@testing-library/react-native';
import { open } from './open';

test('a link that starts the app still has Home under it, so there is a way back', async () => {
  const screen = await open('/dashboard/pro');
  await screen.findByText(/^You’re on Pro/);
  expect(router.canGoBack()).toBe(true);
  await act(async () => router.back());
  expect(screen).toHavePathname('/dashboard');
});

// An app stays on a phone for months; a link in tomorrow's email may name a page it has never heard of.
test('a link to a page this app does not have offers the website, with Home under it', async () => {
  const opened = jest
    .spyOn(WebBrowser, 'openBrowserAsync')
    .mockResolvedValue({ type: WebBrowser.WebBrowserResultType.CANCEL });
  const screen = await open('/dashboard/something-new/1');
  await screen.findByText('This page isn’t in the app yet.');
  await fireEvent.press(
    screen.getByRole('button', { name: 'Open it on the website' }),
  );
  expect(opened).toHaveBeenCalledWith(
    'https://www.usetipme.xyz/dashboard/something-new/1',
    expect.anything(),
  );
  expect(router.canGoBack()).toBe(true);
});
