import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { StyleSheet, type ViewStyle } from 'react-native';
import { json, stubServer } from './growing-server';
import recorded from './made-up/data/tips.json';
import { open } from './open';
import { offPad, onPad, turn } from './pad';

// A list that keeps its place beside what is chosen in it (the board, batch 27), with Tips as the first.
const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(offPad);

const tip = (name: string) => {
  const found = recorded.items.find((one) => one.supporterLabel === name);
  if (!found) throw new Error(`The recorded tips have lost ${name}`);
  return found.tipId;
};
const list = async () => within(await screen.findByTestId('tips'));
/** The row that is lit in the list. */
const lit = async () =>
  (await list())
    .queryAllByRole('button')
    .filter((one) => one.props.accessibilityState?.selected)
    .map((one) => within(one).queryByText('Femi') ?? one).length;
const page = async () => within(await screen.findByTestId('one-tip'));
/** The arrow back, in the bar of the page that is on top at the right. */
const arrow = () => {
  const bars = screen.container.queryAll(
    (one) =>
      (one.type as unknown) === 'RNSScreenStackHeaderConfig' &&
      one.props.title === 'One tip',
  );
  return bars.at(-1)?.props.hideBackButton === false;
};

test('the newest tip stands open beside the list, and its row is lit', async () => {
  onPad();
  await open('/dashboard/tips');
  await (await list()).findByText('Femi');
  await (await page()).findByText(/Femi/);
  expect(screen).toHavePathname('/dashboard/tips');
  expect(await lit()).toBe(1);
});

test('a row opens beside the list and takes the place of the one before it', async () => {
  onPad();
  await open('/dashboard/tips');
  await fireEvent.press(await (await list()).findByText('Mrs Adeyemi'));
  await waitFor(() =>
    expect(screen).toHavePathname(`/dashboard/tips/${tip('Mrs Adeyemi')}`),
  );
  await (await page()).findByText(/Mrs Adeyemi/);
  expect(await (await list()).findByText('Femi')).toBeTruthy();
  expect(await lit()).toBe(1);
  // The list is the way back.
  expect(arrow()).toBe(false);
  await fireEvent.press(await (await list()).findByText('Sade'));
  await waitFor(() =>
    expect(screen).toHavePathname(`/dashboard/tips/${tip('Sade')}`),
  );
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard/tips'));
});

test('a window made narrow shows the tip alone, with the list behind it', async () => {
  onPad();
  await open('/dashboard/tips');
  await fireEvent.press(await (await list()).findByText('Mrs Adeyemi'));
  await page();
  await turn(430);
  expect(screen).toHavePathname(`/dashboard/tips/${tip('Mrs Adeyemi')}`);
  expect(arrow()).toBe(true);
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard/tips'));
  await (await list()).findByText('Femi');
  expect(screen.queryByTestId('one-tip')).toBeNull();
});

test('with no tips yet there is nothing to stand beside', async () => {
  server.answers['GET /v1/me/tips?status=all&limit=33'] = () =>
    json({ data: { items: [], nextCursor: null } });
  onPad();
  await open('/dashboard/tips');
  await screen.findByText('No tips yet');
  expect(screen.queryByTestId('one-tip')).toBeNull();
});

test('a list on an iPhone is the whole page, and none of its rows is lit', async () => {
  await open('/dashboard/tips');
  await (await list()).findByText('Femi');
  expect(await lit()).toBe(0);
  expect(screen.queryByTestId('one-tip')).toBeNull();
});

/** How far in from its sides a page keeps what is on it. */
const gutter = (testID: string) =>
  StyleSheet.flatten(
    screen.getByTestId(testID).props.contentContainerStyle as ViewStyle,
  )?.paddingLeft;

test('what is read stays narrow enough to read, in the middle of the room it has', async () => {
  onPad(1366, 1024);
  await open('/dashboard/tips');
  await (await list()).findByText('Femi');
  await page();
  // 1366 less the sidebar's 266 and the list's 352: 748, for a page of 620.
  expect(gutter('one-tip')).toBe(64);
  expect(gutter('tips')).toBe(16);
  await turn(834, 1210);
  // 834 less a list of 320: 514, so only the least there is.
  expect(gutter('one-tip')).toBe(24);
  await turn(430);
  expect(gutter('tips')).toBe(16);
});

test('a page with the room to itself has its name over what is on it, and small in the bar once that is gone', async () => {
  onPad();
  await open('/dashboard/earnings');
  const name = await screen.findByRole('header', { name: 'Earnings' });
  expect(name).toBeTruthy();
  const bar = () =>
    screen.container
      .queryAll(
        (one) =>
          (one.type as unknown) === 'RNSScreenStackHeaderConfig' &&
          one.props.largeTitle === true,
      )
      .map((one) => one.props.title);
  expect(bar()).not.toContain('Earnings');
  // A list beside its pages too: the phone would shrink its name for good as the list makes room.
  await act(async () => router.dismissTo('/dashboard/tips' as never));
  await (await list()).findByRole('header', { name: 'Tips' });
  expect(bar()).not.toContain('Tips');
});
