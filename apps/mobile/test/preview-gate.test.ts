import type { ExpoConfig } from 'expo/config';

/** The app as a build for these two addresses starts it: its settings, then the website's own client. */
function builtFor(api: string, web: string): RequestCredentials {
  const before = { ...process.env };
  process.env.TIPME_API = api;
  process.env.TIPME_WEB = web;
  let credentials: RequestCredentials | undefined;
  jest.isolateModules(() => {
    const { extra } = (
      jest.requireActual('../app.config') as { default: ExpoConfig }
    ).default;
    jest.doMock('expo-constants', () => ({
      __esModule: true,
      default: { expoConfig: { extra } },
    }));
    require('~/native/config');
    credentials = (
      require('@/lib/api-client') as typeof import('@/lib/api-client')
    ).checkoutCredentials();
  });
  process.env = before;
  return credentials!;
}

test('on the test copy every call carries its password, the ones that need no sign-in too', () => {
  expect(
    builtFor(
      'https://api.staging.usetipme.xyz',
      'https://staging.usetipme.xyz',
    ),
  ).toBe('include');
});
test('on the real TipMe a call that needs no sign-in never says who is asking', () => {
  expect(builtFor('https://api.usetipme.xyz', 'https://www.usetipme.xyz')).toBe(
    'omit',
  );
});
