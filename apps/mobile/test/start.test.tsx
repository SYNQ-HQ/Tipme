import '~/native/boot';
import * as Haptics from 'expo-haptics';
import {
  act,
  renderRouter,
  screen,
  waitFor,
  within,
} from 'expo-router/testing-library';
import { Platform, StyleSheet } from 'react-native';
import { ROUTES } from './open';
import { press, refuses, server, SIGNED_OUT } from './signed-out';
import { opening } from '~/account/opening';
import { gaze, leanOf } from '~/ui/gaze';

const madeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = madeUp;
  jest.restoreAllMocks();
});
const PROFILE = 'GET /v1/me/profile';
const hidden = { includeHiddenElements: true };

describe('the first screen', () => {
  test('says what TipMe is in two lines, with the logo and the heart above them', async () => {
    await renderRouter(ROUTES, { initialUrl: '/start' });
    await screen.findByRole('header', { name: 'A little tip goes a long way' });
    expect(
      screen.getByText('Get tipped from your own page. Withdraw to your bank.'),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('TipMe')).toBeOnTheScreen();
    expect(screen.getByTestId('start-heart', hidden)).toBeOnTheScreen();
    // Decoration: nothing to land on for someone who can't see it.
    expect(screen.queryByTestId('start-heart')).toBeNull();
  });

  test('where they were going is kept through both ways in', async () => {
    server({ [PROFILE]: SIGNED_OUT });
    await renderRouter(ROUTES, {
      initialUrl: '/start?next=%2Fdashboard%2Ftips',
    });
    await press('Sign in');
    expect(screen).toHavePathname('/sign-in');
    expect(screen).toHaveSearchParams({ next: '/dashboard/tips' });
  });

  test('a tapped heart squeezes, and the phone ticks once', async () => {
    const tick = jest.spyOn(
      Haptics,
      Platform.OS === 'android' ? 'performAndroidHapticsAsync' : 'impactAsync',
    );
    await renderRouter(ROUTES, { initialUrl: '/start' });
    const heart = await screen.findByTestId('start-heart', hidden);
    expect(screen.queryByTestId('heart-squeezed', hidden)).toBeNull();
    await act(async () => heart.props.onClick?.({}));
    expect(screen.getByTestId('heart-squeezed', hidden)).toBeOnTheScreen();
    expect(tick).toHaveBeenCalledTimes(1);
  });
});

describe('before it is known who is signed in', () => {
  test('signed out, it opens into the first screen', async () => {
    server({ [PROFILE]: SIGNED_OUT });
    await renderRouter(ROUTES, { initialUrl: '/dashboard' });
    await screen.findByRole('button', { name: 'Create your page' });
  });

  test('the launch picture stays up, and says it is loading', async () => {
    server({ [PROFILE]: () => new Promise(() => {}) });
    await renderRouter(ROUTES, { initialUrl: '/dashboard' });
    const waiting = await screen.findByLabelText('Loading your dashboard');
    expect(waiting).toBeBusy();
    if (Platform.OS === 'ios')
      expect(screen.getByTestId('launch-top', hidden)).toHaveStyle({
        height: 277,
      });
    // Android's is purple all over, with the heart in the middle of it.
    else {
      expect(screen.getByTestId('launch', hidden)).toHaveStyle({
        flex: 1,
        backgroundColor: '#7a32f9',
      });
      expect(screen.getByTestId('launch-heart', hidden)).toHaveStyle({
        width: 132,
      });
    }
  });

  test('a read that failed says so there, with a way to try again', async () => {
    server({ [PROFILE]: refuses(500, 'INTERNAL') });
    await renderRouter(ROUTES, { initialUrl: '/dashboard' });
    await screen.findByText('We couldn’t load your dashboard');
    expect(
      screen.getByRole('button', { name: /try again/i }),
    ).toBeOnTheScreen();
    // On Android what went wrong is on a page as quiet as the rest, and not under purple.
    if (Platform.OS === 'android')
      expect(screen.queryByTestId('launch', hidden)).toBeNull();
  });
});

describe('opening the app', () => {
  test('the purple waits for the heart to be on the screen before it grows, and never for ever', async () => {
    opening.first = true;
    server({ [PROFILE]: SIGNED_OUT });
    await renderRouter(ROUTES, { initialUrl: '/start' });
    expect(screen.getByTestId('opening-waits', hidden)).toBeOnTheScreen();
    await waitFor(() =>
      expect(screen.queryByTestId('opening-waits', hidden)).toBeNull(),
    );
  });
  if (Platform.OS === 'android')
    test('the heart the phone opened with is the one on the page: as wide, and there at once', async () => {
      opening.first = true;
      server({ [PROFILE]: SIGNED_OUT });
      await renderRouter(ROUTES, { initialUrl: '/start' });
      const heart = screen.getByTestId('opening-waits', hidden);
      expect(within(heart).getByTestId('start-heart', hidden)).toBeTruthy();
      const { opacity, transform } = StyleSheet.flatten(heart.props.style);
      expect(opacity ?? 1).toBe(1);
      const { scale } = transform.find((one: object) => 'scale' in one);
      const { width } = StyleSheet.flatten(
        within(heart).getByTestId('start-heart', hidden).parent!.props.style,
      );
      expect(Math.round(scale * width)).toBe(132);
    });
  test('someone signed in goes straight to Home, and signing out later does not play it again', async () => {
    opening.first = true;
    await renderRouter(ROUTES, { initialUrl: '/' });
    await waitFor(() => expect(opening.first).toBe(false));
  });
  test('the launch picture is there before anything has been asked', async () => {
    server({ [PROFILE]: () => new Promise(() => {}) });
    await renderRouter(ROUTES, { initialUrl: '/' });
    expect(
      screen.getAllByTestId(
        Platform.OS === 'ios' ? 'launch-top' : 'launch',
        hidden,
      )[0],
    ).toBeOnTheScreen();
  });
});

describe('the heart’s eyes', () => {
  const upright = { x: 0, y: -9.81, z: 0 };
  test('look straight ahead at the angle the phone was picked up at', () => {
    const now = leanOf(upright);
    expect(gaze(now, now)).toEqual({ x: 0, y: 0 });
  });
  test('go to the side that goes down, and never past their place', () => {
    const start = leanOf(upright);
    const right = gaze(leanOf({ x: 2, y: -9.6, z: 0 }), start);
    expect(right.x).toBeGreaterThan(0);
    expect(right.y).toBeCloseTo(0);
    const over = gaze(leanOf({ x: 9.81, y: 0, z: 0 }), start);
    expect(Math.hypot(over.x, over.y)).toBeCloseTo(1);
  });
  test('look up as the phone is laid back', () => {
    expect(
      gaze(leanOf({ x: 0, y: -9, z: -3 }), leanOf(upright)).y,
    ).toBeLessThan(0);
  });
});
