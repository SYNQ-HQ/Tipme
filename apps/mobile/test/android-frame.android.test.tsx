import '~/native/boot';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import { router } from 'expo-router';
import { DeviceEventEmitter } from 'react-native';
import { followHref } from '~/native/links';
import { redirectSystemPath } from '../src/app/+native-intent';
import { barButton } from './bar-menu';
import { covered, type Drawn } from './menus-shown';
import { open } from './open';
import { typeSearch } from './typed-search';

// Android's frame on a phone, as the board has it (batches 31 to 38): four places in the bar at the bottom, each
// page with a bar of its own, and one way to add one more to a list.

const back = () =>
  act(async () => DeviceEventEmitter.emit('hardwareBackPress'));
const places = () =>
  screen.container
    .queryAll((one) => (one.type as unknown) === 'RNSTabsScreenAndroid')
    .map((one) => (one.props.tabTitle ?? one.props.title) as string);
/** The bar of the page in front. */
const bar = () => {
  const shown = screen
    .getAllByTestId('top-bar')
    .filter((one) => !covered(one as Drawn));
  return within(shown.at(-1)!);
};
const buttons = () =>
  bar()
    .queryAllByRole(/^(button|link)$/ as never)
    .map((one) => one.props.accessibilityLabel as string);

test('the bar has four places, by name', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(places()).toEqual(['Home', 'Tips', 'My QR', 'Page']);
});

test('no page has the phone’s own title bar over the one it draws', async () => {
  for (const path of ['', '/tips', '/qr', '/page', '/qr/print', '/campaigns']) {
    await open(`/dashboard${path}`);
    await screen.findAllByTestId('top-bar');
    const shown = screen.container
      .queryAll((one) => (one.type as unknown) === 'RNSScreenStackHeaderConfig')
      .filter((one) => one.props.hidden !== true);
    expect([path, shown.map((one) => one.props.title)]).toEqual([path, []]);
  }
});

test('My QR is called that on its page too', async () => {
  await open('/dashboard/qr');
  await waitFor(() =>
    expect(bar().getByRole('header', { name: 'My QR' })).toBeOnTheScreen(),
  );
});

test('Home has the bell and the account at its right, and no way back', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(buttons()).toEqual([
    expect.stringMatching(/^Notifications/),
    'Your account',
  ]);
});

test('the account is a page to go back from, and not a sheet with a cross', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await fireEvent.press(bar().getByLabelText('Your account'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/more'));
  expect(barButton('Close')).toBeNull();
  await barButton('Back')!.press();
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});

test('what you do comes over the page, with a cross', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await act(async () => router.push('/dashboard/withdraw'));
  await waitFor(() => expect(barButton('Close')).not.toBeNull());
  await barButton('Close')!.press();
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});

test.each([
  ['/dashboard/earnings', '/dashboard'],
  ['/dashboard/tips/tip_ade_1', '/dashboard/tips'],
  ['/dashboard/qr/print', '/dashboard/qr'],
])(
  'a link to %s has the page before it to go back to',
  async (path, before) => {
    await open(redirectSystemPath({ path, initial: true }));
    await waitFor(() => expect(screen).toHavePathname(path));
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname(before));
  },
);

test('one tip opens over the tab it was pressed in', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await act(async () => followHref(router, '/dashboard/tips/tip_ade_1'));
  expect(screen).toHaveSegments(expect.arrayContaining(['(home)']) as never);
  await barButton('Back')!.press();
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});

test('tips are searched for in their own place, and the phone’s back ends it', async () => {
  await open('/dashboard/tips');
  await screen.findAllByText(/Femi/);
  await barButton('Search tips')!.press();
  await typeSearch('Femi');
  await waitFor(() =>
    expect(screen.getAllByTestId('match').length).toBeGreaterThan(0),
  );
  // Still the same page: nothing was gone to.
  expect(screen).toHavePathname('/dashboard/tips');
  await back();
  expect(screen).toHavePathname('/dashboard/tips');
  await waitFor(() => expect(screen.queryAllByRole('search')).toHaveLength(0));
  expect(barButton('Search tips')).not.toBeNull();
});

test('one more is added by the button over the end of the list', async () => {
  await open('/dashboard/campaigns');
  const fab = within(await screen.findByTestId('fab'));
  expect(buttons()).not.toContain('New campaign');
  await fireEvent.press(fab.getByRole('button', { name: 'New campaign' }));
  // The sheet that names one, over the list.
  expect(
    await screen.findByRole('button', { name: 'Create' }),
  ).toBeOnTheScreen();
});
