import '~/native/boot';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import { router } from 'expo-router';
import { DeviceEventEmitter, StyleSheet } from 'react-native';
import { roomFor } from '~/pad/room';
import { deviceIcon } from '~/settings/security-page';
import { barButton } from './bar-menu';
import { covered, type Drawn } from './menus-shown';
import { open } from './open';
import { offPad, onPad, turn } from './pad';

// Tablets and phones that unfold (the board, batches 39 to 41): the places in a strip at the side, a list beside
// what was chosen in it, and a task in a box over the page.

beforeEach(() => localStorage.clear());
afterEach(offPad);

const strip = () => within(screen.getAllByTestId('strip').at(-1)!);
const said = (role: 'tab' | 'button') =>
  strip()
    .getAllByRole(role)
    .map((one) => one.props.accessibilityLabel as string);
const bar = () =>
  within(
    screen
      .getAllByTestId('top-bar')
      .filter((one) => !covered(one as Drawn))
      .at(-1)!,
  );

test('how a window is laid out goes by Google’s widths, on any Android', () => {
  expect([412, 599, 600, 839, 840, 1280].map((w) => roomFor(false, w))).toEqual(
    ['phone', 'phone', 'upright', 'upright', 'wide', 'wide'],
  );
});

test('upright, the four places are in a strip, with the account at its foot', async () => {
  onPad(800, 1280);
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(said('tab')).toEqual(['Home', 'Tips', 'My QR', 'Page']);
  expect(said('button')).toEqual(['Open menu', 'Your account']);
  // Whose place it is stands in the strip, and isn't said again in the bar.
  expect(bar().queryByLabelText('Your account')).toBeNull();
  await fireEvent.press(strip().getByRole('tab', { name: 'Tips' }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/tips'));
  expect(strip().getByRole('tab', { name: 'Tips' })).toBeSelected();
  // Android rounds a mark only when it was there before its colour came: without this it turns square on moving.
  for (const pill of strip().getAllByTestId('pill'))
    expect(pill.props.collapsable).toBe(false);
});

test('with the places at the side, a page goes down to the edge: no room is kept for a bar', async () => {
  const kept = () =>
    screen.container.queryAll(
      (one) =>
        (one as { type?: unknown }).type === 'RNSSafeAreaView' &&
        (one.props as { edges?: { bottom?: boolean } }).edges?.bottom === true,
    ).length;
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(kept()).toBeGreaterThan(0);
  onPad(1280, 800);
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(kept()).toBe(0);
});

test('the menu comes over the page with every place, and the phone’s back closes it', async () => {
  onPad(800, 1280);
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await fireEvent.press(strip().getByLabelText('Open menu'));
  const side = within(screen.getByTestId('sidebar'));
  expect(side.getByLabelText('Earnings')).toBeOnTheScreen();
  await act(async () => DeviceEventEmitter.emit('hardwareBackPress'));
  await waitFor(() => expect(screen.queryByTestId('sidebar')).toBeNull());
  expect(screen).toHavePathname('/dashboard');
  await fireEvent.press(strip().getByLabelText('Open menu'));
  await fireEvent.press(
    within(screen.getByTestId('sidebar')).getByLabelText('Print'),
  );
  await waitFor(() => expect(screen).toHavePathname('/dashboard/qr/print'));
  await waitFor(() => expect(screen.queryByTestId('sidebar')).toBeNull());
});

test('at its widest every place is named, and Home says its own name', async () => {
  onPad(1280, 800);
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(said('button')).toEqual(expect.arrayContaining(['Home', 'Earnings']));
  expect(strip().queryByLabelText('Open menu')).toBeNull();
  expect(bar().getByRole('header', { name: 'Home' })).toBeOnTheScreen();
});

test('a tip opens beside the list it was chosen in', async () => {
  onPad(1280, 800);
  await open('/dashboard/tips');
  const list = within(await screen.findByTestId('list-pane'));
  await fireEvent.press((await list.findAllByText('Femi'))[0]!);
  const detail = within(screen.getByTestId('detail-pane'));
  expect(await detail.findByText('Reference')).toBeOnTheScreen();
  expect(list.getAllByText('Femi').length).toBeGreaterThan(0);
});

test('upright there is one page at a time', async () => {
  onPad(800, 1280);
  await open('/dashboard/tips');
  await fireEvent.press((await screen.findAllByText('Femi'))[0]!);
  expect(await screen.findByText('Reference')).toBeOnTheScreen();
  expect(barButton('Back')).not.toBeNull();
});

test.each([
  ['/dashboard', '/dashboard/withdraw'],
  ['/dashboard', '/dashboard/dev/key?mode=live'],
  ['/dashboard/giving', '/dashboard/giving/withdraw'],
  ['/dashboard/giving', '/dashboard/giving/invite'],
  ['/dashboard/business', '/dashboard/business/withdraw'],
  ['/dashboard/business', '/dashboard/business/invite'],
])(
  'over %s, %s stands in a box, and is left by its cross',
  async (under, path) => {
    onPad(1280, 800);
    await open(under);
    await screen.findAllByTestId('hero');
    await act(async () => router.push(path as never));
    const box = await screen.findByTestId('box');
    expect(StyleSheet.flatten(box.props.style as object)).toMatchObject({
      width: 560,
    });
    await waitFor(() => expect(barButton('Close')).not.toBeNull());
    await barButton('Close')!.press();
    await waitFor(() => expect(screen.queryByTestId('box')).toBeNull());
  },
);

test('a touch beside the box leaves it, as going back does', async () => {
  onPad(1280, 800);
  await open('/dashboard');
  await screen.findAllByTestId('hero');
  await act(async () => router.push('/dashboard/withdraw'));
  await screen.findByTestId('box');
  await fireEvent.press(
    screen.getByTestId('beside-box', { includeHiddenElements: true }),
  );
  await waitFor(() => expect(screen.queryByTestId('box')).toBeNull());
});

test('a phone that is folded has its bar again, on the page that was open', async () => {
  onPad(900, 850);
  await open('/dashboard/tips');
  await screen.findAllByText(/Femi/);
  expect(screen.getAllByTestId('strip')).not.toHaveLength(0);
  await turn(412, 915);
  expect(screen.queryByTestId('strip')).toBeNull();
  expect(screen).toHavePathname('/dashboard/tips');
});

// What the tablets' drawings (batches 39 to 41) and the app did not agree on.
const styleOf = (id: string, at = -1) =>
  StyleSheet.flatten(screen.getAllByTestId(id).at(at)!.props.style as object);

test.each(['/dashboard', '/dashboard/business', '/dashboard/giving'])(
  'on %s the money keeps to the first of two columns, with its buttons under it',
  async (path) => {
    onPad(1280, 800);
    await open(path);
    await screen.findAllByTestId('aside');
    const column = within(screen.getAllByTestId('column').at(-1)!);
    const hero = await column.findByTestId('hero');
    expect(StyleSheet.flatten(hero.props.style as object)).not.toHaveProperty(
      'flexDirection',
    );
  },
);

test('the week’s bars are as round as every other chart’s', async () => {
  await open('/dashboard');
  await screen.findAllByTestId('home-bar');
  expect(styleOf('home-bar')).toMatchObject({
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderRadius: 4,
  });
});

test('the page as people see it is on a pale phone, on the page’s own ground', async () => {
  onPad(1280, 800);
  await open('/dashboard/page');
  await screen.findByTestId('page-phone');
  expect(styleOf('phone-mat')).not.toHaveProperty('backgroundColor');
  expect(styleOf('phone-shell')).toMatchObject({
    padding: 8,
    borderRadius: 44,
    backgroundColor: '#e7e0e8',
  });
});

test('what changes a design is a page of its own, clear of the edges and close to the bar', async () => {
  onPad(1280, 800);
  await open('/dashboard/studio');
  await screen.findByTestId('design-pane');
  expect(styleOf('design-pane')).toMatchObject({
    width: 380,
    marginRight: 24,
    marginBottom: 24,
    borderRadius: 28,
    paddingTop: 8,
  });
});

test('a list that isn’t a tab’s first page has its name tall over it', async () => {
  onPad(1280, 800);
  await open('/dashboard/campaigns');
  const list = within(await screen.findByTestId('list-pane'));
  await list.findAllByText('Instagram bio');
  const names = list
    .getAllByText('Campaigns', { includeHiddenElements: true })
    .map((one) => StyleSheet.flatten(one.props.style as object) as object);
  expect(names).toContainEqual(expect.objectContaining({ fontSize: 28 }));
});

test('what adds one more is in line with what is on a wide page', async () => {
  onPad(800, 1280);
  await open('/dashboard/campaigns');
  await screen.findByTestId('fab');
  // The page is 704 wide, and what is on it 640.
  expect(styleOf('fab')).toMatchObject({ right: 32 });
});

test('a tablet is drawn as one in the list of what is signed in', () => {
  expect(deviceIcon('tablet')).toBe('pad');
  expect(deviceIcon('iPad')).toBe('pad');
  expect(deviceIcon('phone')).toBe('phone');
  expect(deviceIcon('Chrome on Windows')).toBe('web');
});

test('a campaign’s chart stands as far from its numbers as one group does from another', async () => {
  await open('/dashboard/campaigns');
  await fireEvent.press((await screen.findAllByText('Instagram bio'))[0]!);
  const card = await screen.findByTestId('campaign-card');
  // With the page's own 10 between its parts: 24.
  const under = card
    .queryAll((one) => Boolean(one.props.style))
    .map((one) => StyleSheet.flatten(one.props.style as object));
  expect(under).toContainEqual(expect.objectContaining({ marginBottom: 14 }));
});
