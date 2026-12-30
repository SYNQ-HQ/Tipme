import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import { changed } from '~/pad/beside';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { noPage } from './no-page';
import { open } from './open';
import { offPad, onPad, turn } from './pad';

// The account on an iPad (the board, batch 28): its list at the left, and whatever is open in it at the right.
const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(offPad);

const MORE = '/dashboard/more';
const SETTINGS = '/dashboard/settings';
const list = async () =>
  within(await screen.findByTestId('more', {}, { timeout: 4000 }));
const row = async (name: RegExp) =>
  (await list()).findByRole('link', { name }, { timeout: 4000 });
/** The rows that are lit, by the first words of each. */
const lit = () =>
  within(screen.getByTestId('more'))
    .queryAllByRole('link')
    .filter((one) => one.props.accessibilityState?.selected)
    .map((one) => String(one.props.accessibilityLabel).split(',')[0]);

test('it opens on the list and the bank account beside it', async () => {
  onPad();
  await open(MORE);
  expect(await screen.findByTestId('bank-part')).toBeTruthy();
  await row(/^Plan/);
  await waitFor(() => expect(lit()).toEqual(['Bank account']));
  // A place with the sidebar beside it is not closed.
  expect(barButton('Close')).toBeNull();
  expect(barButton('Back')).toBeNull();
});

test('a row opens beside the list and takes the place of the one before it', async () => {
  onPad();
  await open(MORE);
  await fireEvent.press(await row(/^Plan/));
  await waitFor(() => expect(screen).toHavePathname(`${SETTINGS}/plan`));
  await waitFor(() => expect(lit()).toEqual(['Plan']));
  await fireEvent.press(await row(/^Sign-in and security/));
  await screen.findByTestId('security');
  expect(lit()).toEqual(['Sign-in and security']);
  expect(barButton('Back')).toBeNull();
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname(MORE));
});

test('opened by a link, a part of it has the list beside it and no way back', async () => {
  onPad();
  await open(`${SETTINGS}/security`);
  await screen.findByTestId('security');
  await waitFor(() => expect(lit()).toEqual(['Sign-in and security']));
  expect(barButton('Back')).toBeNull();
  expect(barButton('Close')).toBeNull();
  await fireEvent.press(await row(/^Help/));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/help'));
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname(MORE));
});

test('the page they are on keeps its tick, whatever is open beside the list', async () => {
  onPad();
  await open(`${SETTINGS}/security`);
  await screen.findByTestId('security');
  expect(
    await (await list()).findByLabelText(/^Adaeze Okon, .*open now$/),
  ).toBeTruthy();
});

test('it is called an iPad where it is one', async () => {
  onPad();
  const asks = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await open(`${SETTINGS}/security`);
  const part = within(await screen.findByTestId('security'));
  expect(await part.findByText('This iPad')).toBeTruthy();
  expect(part.queryByText('This iPhone')).toBeNull();
  await fireEvent.press(part.getByText('Sign out everywhere else'));
  expect(asks.mock.lastCall?.[1]).toContain('This iPad stays signed in.');
  asks.mockRestore();
});

test('the old address of Settings is the same list, with the bank beside it', async () => {
  onPad();
  await open(SETTINGS);
  expect(await screen.findByTestId('bank-part')).toBeTruthy();
  await waitFor(() => expect(lit()).toEqual(['Bank account']));
});

test('a page further in keeps its row lit, and has a way back', async () => {
  onPad();
  await open(MORE);
  await fireEvent.press(await row(/^Plan/));
  await waitFor(() => expect(screen).toHavePathname(`${SETTINGS}/plan`));
  await act(async () => router.push('/dashboard/pro/all'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/pro/all'));
  expect(lit()).toEqual(['Plan']);
  const bar = screen.container
    .queryAll(
      (one) =>
        (one.type as unknown) === 'RNSScreenStackHeaderConfig' &&
        one.props.title === 'In Pro',
    )
    .at(-1);
  expect(bar?.props.hideBackButton).toBe(false);
});

test('somewhere they get tips is lit by which it is', async () => {
  const roles = me['/v1/me/business-roles'].data;
  const [one] = roles.works;
  server.answers['GET /v1/me/business-roles'] = () =>
    json({
      data: {
        ...roles,
        works: [one, { ...one, memberId: 'm2', businessName: 'Bean There' }],
      },
    });
  onPad();
  await open(MORE);
  await fireEvent.press(await row(/^Bean There/));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/work'));
  await waitFor(() => expect(lit()).toEqual([`Bean There`]));
});

test('what a page changed shows in the list at once', async () => {
  const bank = (bankName: string) => () =>
    json({
      data: {
        destination: {
          bankName,
          last4: '4821',
          accountName: 'ADAEZE OKON',
          status: 'verified',
        },
        bankChangesFrom: null,
      },
    });
  server.answers['GET /v1/me/collect'] = () => refused('NOT_FOUND', 404);
  server.answers['GET /v1/me/payout-destination'] = bank('Zenith Bank');
  onPad();
  await open(MORE);
  await row(/^Bank account, Zenith Bank/);
  server.answers['GET /v1/me/payout-destination'] = bank('Kuda');
  await act(async () => changed(MORE));
  await row(/^Bank account, Kuda/);
});

test('with no page of their own, how they sign in comes first', async () => {
  noPage(server);
  onPad();
  await open(MORE);
  await screen.findByTestId('security');
  await waitFor(() => expect(lit()).toEqual(['Sign-in and security']));
  expect(screen.queryByTestId('bank-part')).toBeNull();
});

test('with no page of their own, what they run is in the sidebar, and leads there', async () => {
  noPage(server);
  onPad();
  await open(MORE);
  await screen.findByTestId('security');
  const side = within(await screen.findByTestId('sidebar'));
  await side.findByLabelText('Grace Chapel Lekki');
  expect(
    side.getAllByRole('button').map((one) => one.props.accessibilityLabel),
  ).toEqual([
    'Hide sidebar',
    'Mama Put Lekki',
    'Grace Chapel Lekki',
    'Your account, c•••@example.com',
  ]);
  expect(
    side.getByLabelText(/^Your account/).props.accessibilityState.selected,
  ).toBe(true);
  await fireEvent.press(side.getByLabelText('Mama Put Lekki'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/business'));
});

test('Developers, which needs a page, is not offered without one', async () => {
  noPage(server);
  await open(MORE);
  await row(/^What’s new/);
  await act(async () => jest.advanceTimersByTimeAsync(500));
  expect(
    within(screen.getByTestId('more')).queryByRole('link', {
      name: /^Developers/,
    }),
  ).toBeNull();
});

test('a window made narrow has the list alone, and its cross', async () => {
  onPad();
  await open(MORE);
  await screen.findByTestId('bank-part');
  await turn(430);
  expect(screen.queryByTestId('bank-part')).toBeNull();
  expect(lit()).toEqual([]);
  await row(/^Bank account/);
  expect(barButton('Close')).not.toBeNull();
});
