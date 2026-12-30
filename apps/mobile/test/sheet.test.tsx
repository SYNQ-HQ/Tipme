import '~/native/boot';
import { act, fireEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { open, wordsOn } from './open';

// On an iPhone a tip is a page of its tab (tips.ios.test.tsx).
const onAndroid = Platform.OS === 'ios' ? test.skip : test;
onAndroid('a sheet stays with the screen it was opened on', async () => {
  const screen = await open('/dashboard');
  await fireEvent.press((await screen.findAllByText('Femi'))[0]!);
  await screen.findByText('Reference');
  // A link opened the app at another page.
  await act(async () => router.push('/dashboard/help'));
  await screen.findByText('What do you need help with?');
  expect(wordsOn(screen)).not.toContain('Reference');
  await act(async () => router.back());
  expect(wordsOn(screen)).toContain('Reference');
});
