import '~/native/boot';
import { Platform } from 'react-native';
import { refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';

const server = stubServer();
// The iPhone's own page: pro.ios.test.tsx.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

onAndroid(
  'Pro says that it renews at the store, and what is in it',
  async () => {
    const screen = await open('/dashboard/pro');
    await screen.findByText('You’re on Pro');
    const said = wordsOn(screen);
    for (const words of [
      'through Google Play',
      'Use what you’re paying for',
      'What’s in Pro',
    ])
      expect(said).toContain(words);
    // Only what is built is listed.
    expect(said).not.toContain('Coming');
  },
);

onAndroid(
  'a plan that didn’t load says nothing changed, and offers nothing to buy',
  async () => {
    server.answers = { 'GET /v1/me/pro': () => refused('INTERNAL_ERROR') };
    const screen = await open('/dashboard/pro');
    await screen.findByText('We couldn’t load your plan');
    expect(screen.queryByRole('button', { name: /Get Pro|Pay/ })).toBeNull();
  },
);
