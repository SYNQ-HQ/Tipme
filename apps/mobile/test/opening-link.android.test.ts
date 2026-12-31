import * as Linking from 'expo-linking';
import { redirectSystemPath } from '../src/app/+native-intent';

// The router waits 150 milliseconds for the link that opened the app, and then opens Home: a phone busy with
// starting it is slower than that. Android's own note of the link is there at once.
let kept: string | null;
beforeEach(() => {
  kept = null;
  jest.spyOn(Linking, 'getLinkingURL').mockImplementation(() => kept);
  jest.spyOn(Linking, 'clearInitialURL').mockImplementation(() => {
    kept = null;
  });
});

test('the link the app was opened with is kept, though the router stopped waiting for it', () => {
  kept = 'tipme://dashboard/qr';
  expect(redirectSystemPath({ path: 'tipme:///', initial: true })).toBe(
    '/dashboard/qr',
  );
});
test('one that came while it was opening takes its place', () => {
  kept = 'tipme://dashboard/withdraw';
  expect(
    redirectSystemPath({ path: 'tipme://dashboard/qr', initial: true }),
  ).toBe('/dashboard/withdraw');
});
test('opened by its icon, it opens on Home', () => {
  expect(redirectSystemPath({ path: 'tipme:///', initial: true })).toBe('/');
});
test('a link is followed once: opened again by its icon, TipMe is on Home', () => {
  kept = 'tipme://dashboard/qr';
  redirectSystemPath({ path: 'tipme:///', initial: true });
  expect(redirectSystemPath({ path: 'tipme:///', initial: true })).toBe('/');
  // Nor one that came while it was open.
  kept = 'tipme://dashboard/tips';
  redirectSystemPath({ path: 'tipme://dashboard/tips', initial: false });
  expect(redirectSystemPath({ path: 'tipme:///', initial: true })).toBe('/');
});
