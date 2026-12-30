import '~/native/boot';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { StyleSheet, type ViewStyle } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { stubServer } from './growing-server';
import { startOver } from './made-up';
import { open, ROUTES, wordsOn } from './open';
import { offPad, onPad, turn } from './pad';

// What people do every day, on an iPad (the board, batch 27): Home, Search, what happened, and a withdrawal.
const server = stubServer();
const PIN = '4829';
beforeEach(() => localStorage.clear());
afterEach(offPad);

const at = async (testID: string) => within(await screen.findByTestId(testID));
const style = (testID: string) =>
  StyleSheet.flatten(
    screen.getByTestId(testID).props.style as ViewStyle,
  ) as ViewStyle;

const chosen = () =>
  within(screen.getByTestId('sidebar'))
    .getAllByRole('button')
    .filter((one) => one.props.accessibilityState?.selected)
    .map((one) => one.props.accessibilityLabel as string);

describe('Home', () => {
  test('stands in two columns, with its buttons beside the balance', async () => {
    onPad();
    await open('/dashboard');
    const left = await at('column');
    expect(left.getByText('Recent tips')).toBeTruthy();
    expect(left.queryByText('This week')).toBeNull();
    const right = await at('aside');
    expect(right.getByText('This week')).toBeTruthy();
    expect(style('hero').flexDirection).toBe('row');
    // There is room for more of them than on an iPhone.
    const recent = await at('home-recent');
    expect(recent.getAllByRole('button').length).toBe(7);
  });
  test('is one column in a narrow window, as on an iPhone', async () => {
    onPad();
    await open('/dashboard');
    await screen.findByTestId('aside');
    await turn(430);
    expect(screen.queryByTestId('aside')).toBeNull();
    expect(style('hero').flexDirection).toBeUndefined();
    expect(screen.getByText('This week')).toBeTruthy();
    expect((await at('home-recent')).getAllByRole('button').length).toBe(5);
  });
});

test('in a window of its own, the bar leaves room for the buttons that close it', async () => {
  onPad(834, 1000, [1210, 834]);
  await open('/dashboard');
  await screen.findByTestId('top-bar');
  expect(style('top-bar').left).toBe(92);
});

describe('what happened', () => {
  const bell = async () =>
    fireEvent.press(
      await screen.findByRole('button', { name: /^Notifications, / }),
    );
  test('opens from the bell over Home, and goes when one of it is opened', async () => {
    onPad();
    await open('/dashboard');
    await screen.findByTestId('aside');
    await bell();
    const over = await at('bell');
    await over.findByText('Notifications');
    expect(screen).toHavePathname('/dashboard');
    const rows = await waitFor(() => {
      const found = over.getAllByRole('link', { name: /tipped you/ });
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    await fireEvent.press(rows[0]!);
    await waitFor(() => expect(screen.queryByTestId('bell')).toBeNull());
    await screen.findByTestId('one-tip');
    expect(chosen()).toEqual(['Home']);
  });
  test('goes when the page beside it is pressed, or the window is made narrow', async () => {
    onPad(834, 1210);
    await open('/dashboard');
    const bar = await at('top-bar');
    await fireEvent.press(bar.getByLabelText(/^Notifications/));
    await screen.findByTestId('bell');
    await fireEvent.press(screen.getByLabelText('Close notifications'));
    await waitFor(() => expect(screen.queryByTestId('bell')).toBeNull());
    await fireEvent.press(bar.getByLabelText(/^Notifications/));
    await screen.findByTestId('bell');
    await turn(430);
    await waitFor(() => expect(screen.queryByTestId('bell')).toBeNull());
  });
});

describe('Search', () => {
  const look = async (words: string) => {
    const [field] = screen.container.queryAll(
      (one) => (one.type as unknown) === 'RNSSearchBar',
    );
    await fireEvent(field!, 'changeText', { nativeEvent: { text: words } });
  };
  test('keeps what was found beside the tip that was chosen', async () => {
    onPad();
    await open('/dashboard/find');
    const find = await at('find');
    await find.findByText('Look through');
    expect(await screen.findByText('Choose a tip')).toBeTruthy();
    await look('Sade');
    const row = await find.findByRole('button', { name: /Sade/ });
    await fireEvent.press(row);
    await (await at('one-tip')).findByText(/Sade/);
    expect(screen.queryByText('Choose a tip')).toBeNull();
    // It is still Search that is open, not Tips.
    expect(chosen()).toEqual(['Search']);
    expect(
      find.getByRole('button', { name: /Sade/ }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    await look('Femi');
    await fireEvent.press(
      (await find.findAllByRole('button', { name: /Femi/ }))[0]!,
    );
    await (await at('one-tip')).findByText(/Femi/);
  });
});

describe('a withdrawal', () => {
  const AMOUNT = 'Amount to withdraw, in naira';
  const key = async (name: string) =>
    fireEvent.press(screen.getByRole('button', { name }));
  const withPin = async () => {
    startOver();
    await apiFetch('/v1/me/withdrawal-pin', {
      method: 'PUT',
      body: { emailCode: '123456', pin: PIN },
    });
    server.sent = [];
    await renderRouter(ROUTES, { initialUrl: '/dashboard/withdraw' });
  };
  test('has its number keys on the sheet, for the amount and for the PIN', async () => {
    onPad();
    await withPin();
    const field = await screen.findByLabelText(AMOUNT);
    expect(field).toHaveProp('showSoftInputOnFocus', false);
    await key('2');
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦2');
    for (const one of ['5', '0', '0', '0']) await key(one);
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦25,000');
    await key('Delete');
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦2,500');
    await key('Continue');
    await screen.findByLabelText('Withdrawal PIN');
    for (const one of PIN.slice(0, 3)) await key(one);
    expect(server.sent.some((one) => one.url === '/v1/me/withdrawals')).toBe(
      false,
    );
    await key(PIN.slice(3));
    await waitFor(() => expect(wordsOn(screen)).toContain('is on its way'));
    expect(
      server.sent.filter((one) => one.url === '/v1/me/withdrawals'),
    ).toHaveLength(1);
  });
  test('in a narrow window it has the phone’s own', async () => {
    onPad(430);
    await withPin();
    const field = await screen.findByLabelText(AMOUNT);
    expect(field).not.toHaveProp('showSoftInputOnFocus', false);
    expect(screen.queryByRole('button', { name: '2' })).toBeNull();
  });
});
