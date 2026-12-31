import '~/native/boot';
import {
  act,
  fireEvent,
  renderHook,
  waitFor,
  within,
} from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { useGone } from '~/pad/hero';
import { roomFor } from '~/pad/room';
import { open } from './open';
import { offPad, onPad, turn } from './pad';

// The iPad's frame (the board, batches 27 to 29): the same places in a sidebar, in a bar at the top, or as the
// iPhone has them, by how wide the window is.
beforeEach(() => localStorage.clear());
afterEach(offPad);

const side = () => within(screen.getByTestId('sidebar'));
const names = () =>
  side()
    .getAllByRole('button')
    .map((one) => one.props.accessibilityLabel as string);
const chosen = () =>
  side()
    .getAllByRole('button')
    .filter((one) => one.props.accessibilityState?.selected)
    .map((one) => one.props.accessibilityLabel as string);
const bottomBar = () =>
  screen.container.queryAll(
    (one) => (one.type as unknown) === 'RNSTabsHostIOS',
  )[0]?.props.tabBarHidden;

test('how a window is laid out depends on its width, and only on an iPad', () => {
  expect([430, 699, 700, 999, 1000, 1366].map((w) => roomFor(true, w))).toEqual(
    ['phone', 'phone', 'upright', 'upright', 'wide', 'wide'],
  );
  expect(roomFor(false, 1366)).toBe('phone');
});

test('lying down, every place stands in the sidebar and there is no bar at the bottom', async () => {
  onPad();
  await open('/dashboard');
  await waitFor(() => expect(names()).toContain('Developers'));
  expect(names()).toEqual([
    'Hide sidebar',
    'Search',
    'Home',
    'Tips',
    'QR',
    'Page',
    'Earnings',
    'Campaigns',
    'Print',
    'Tip button',
    'Developers',
    'Your account, Adaeze Okon',
  ]);
  expect(chosen()).toEqual(['Home']);
  expect(bottomBar()).toBe(true);
});

test('a place opens from the sidebar with its tab under it, and Home comes back from it', async () => {
  onPad();
  await open('/dashboard');
  await screen.findByTestId('sidebar');
  await fireEvent.press(side().getByLabelText('Earnings'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/earnings'));
  expect(chosen()).toEqual(['Earnings']);
  await fireEvent.press(side().getByLabelText('Campaigns'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/campaigns'));
  // Back in Home's tab, it is Home that is open and not Earnings.
  await fireEvent.press(side().getByLabelText('Home'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
  // A window made narrow has a way back: the page before it is there.
  await fireEvent.press(side().getByLabelText('Campaigns'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/campaigns'));
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard/qr'));
});

test('upright, four places and Search are at the top, and the sidebar comes over the page', async () => {
  onPad(834, 1210);
  await open('/dashboard');
  const top = within(await screen.findByTestId('top-bar'));
  expect(screen.queryByTestId('sidebar')).toBeNull();
  expect(
    top.getAllByRole('button').map((one) => one.props.accessibilityLabel),
  ).toEqual([
    'Show sidebar',
    'Home',
    'Tips',
    'QR',
    'Page',
    'Search',
    expect.stringMatching(/^Notifications/),
    'Your account',
  ]);
  await fireEvent.press(top.getByLabelText('Show sidebar'));
  await fireEvent.press(side().getByLabelText('Print'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/qr/print'));
  // Chosen from, it goes.
  await waitFor(() => expect(screen.queryByTestId('sidebar')).toBeNull());
});

test('put away, the sidebar leaves the bar at the top until it is asked for', async () => {
  onPad();
  await open('/dashboard/tips');
  await fireEvent.press(
    (await screen.findByTestId('sidebar')) &&
      side().getByLabelText('Hide sidebar'),
  );
  expect(screen.queryByTestId('sidebar')).toBeNull();
  const top = within(screen.getByTestId('top-bar'));
  await fireEvent.press(top.getByLabelText('Show sidebar'));
  expect(screen.getByTestId('sidebar')).toBeTruthy();
});

test('made narrow, the window is the iPhone’s, on the page that was open; wide again, it is there still', async () => {
  onPad();
  await open('/dashboard/tips');
  await screen.findByTestId('sidebar');
  await turn(430);
  expect(screen.queryByTestId('sidebar')).toBeNull();
  expect(screen.queryByTestId('top-bar')).toBeNull();
  expect(bottomBar()).toBeFalsy();
  expect(screen).toHavePathname('/dashboard/tips');
  await turn(1210);
  expect(side().getByLabelText('Tips')).toBeTruthy();
  expect(chosen()).toEqual(['Tips']);
  expect(screen).toHavePathname('/dashboard/tips');
});

test('an iPhone has none of it', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(screen.queryByTestId('sidebar')).toBeNull();
  expect(screen.queryByTestId('top-bar')).toBeNull();
});

test('the account is at the foot of the sidebar, and its pages keep the sidebar beside them', async () => {
  onPad();
  await open('/dashboard/tips');
  await screen.findByTestId('sidebar');
  await fireEvent.press(side().getByLabelText('Your account, Adaeze Okon'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/more'));
  const sides = () => screen.getAllByTestId('sidebar');
  const front = () => within(sides().at(-1)!);
  expect(
    front()
      .getAllByRole('button')
      .filter((one) => one.props.accessibilityState?.selected)
      .map((one) => one.props.accessibilityLabel),
  ).toEqual(['Your account, Adaeze Okon']);
  // Any place is one press away from it.
  await fireEvent.press(front().getByLabelText('QR'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/qr'));
  expect(chosen()).toEqual(['QR']);
});

test('Home’s purple goes on behind the sidebar, and only Home’s', async () => {
  onPad();
  await open('/dashboard');
  await screen.findByTestId('sidebar');
  expect(screen.getByTestId('behind')).toBeTruthy();
  await fireEvent.press(side().getByLabelText('Tips'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/tips'));
  expect(screen.queryByTestId('behind')).toBeNull();
});

test('turned, how far a page has gone is measured under its new bar', async () => {
  const at = { now: 0 };
  const y = { set: (to: number) => (at.now = to) } as never;
  const page = await renderHook(
    ({ rest }: { rest: number }) => useGone(y, rest),
    { initialProps: { rest: 0 } },
  );
  await act(async () => page.result.current(0));
  // The phone moves the page under its new bar before the app has been told it is turned.
  await act(async () => page.result.current(-50));
  await page.rerender({ rest: 50 });
  expect(at.now).toBe(0);
  await act(async () => page.result.current(70));
  expect(at.now).toBe(120);
});

test('the page tells of every move, the last one too', async () => {
  onPad();
  await open('/dashboard');
  const page = await screen.findByTestId('home');
  // With a longer wait between them the phone drops the last, and never sends it.
  expect(page.props.scrollEventThrottle).toBeLessThanOrEqual(17);
});
