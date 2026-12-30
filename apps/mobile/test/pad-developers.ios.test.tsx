import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import { barMenu } from './bar-menu';
import { answer, APP, forgetAnswers, HOOK } from './developers-help';
import { open } from './open';
import { backOf, offPad, onPad, turn } from './pad';
import { at } from './seen';
import { answer as choose } from './steps';

// Developers on an iPad (the board, batch 29): its list keeps its place, and each part opens beside it.
const AT = '/dashboard/developers';
const KEY = 'key_demo00000000000000000001';
let alert: jest.SpyInstance;
beforeEach(() => {
  localStorage.clear();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => {
  forgetAnswers();
  alert.mockRestore();
  offPad();
});

const wait = { timeout: 4000 };
const list = async () =>
  within(await screen.findByTestId('developers', {}, wait));
const row = async (name: RegExp) =>
  (await list()).findByRole('link', { name }, wait);
const press = async (name: RegExp) => fireEvent.press(await row(name));
/** Whether the row of this name, and no other, is the one that is open. */
const lit = (name: RegExp) => {
  const all = within(screen.getByTestId('developers'));
  expect(
    all
      .getAllByRole('link')
      .filter((one) => one.props.accessibilityState?.selected),
  ).toEqual([all.getByRole('link', { name })]);
};
const chosen = () =>
  within(screen.getByTestId('sidebar'))
    .getAllByRole('button')
    .filter((one) => one.props.accessibilityState?.selected)
    .map((one) => one.props.accessibilityLabel as string);

test('it opens on its list and the keys beside it', async () => {
  onPad();
  await open(AT);
  expect(await screen.findByTestId('developers-keys', {}, wait)).toBeTruthy();
  await waitFor(() => lit(/^Keys/));
  expect(chosen()).toEqual(['Developers']);
  expect(backOf('Keys')).toBe(false);
});

test('each part takes the place of the one before it, with its own row lit', async () => {
  answer('GET', '/overview', () => ({
    data: {
      modes: { test: true, live: true },
      oauthApps: true,
      steps: {
        testKey: true,
        testCall: false,
        testCheckoutPaid: false,
        testEndpoint: false,
        liveKey: false,
      },
    },
  }));
  onPad();
  await open(AT);
  await press(/^Webhooks/);
  await screen.findByTestId('developers-webhooks', {}, wait);
  await waitFor(() => lit(/^Webhooks/));
  expect(backOf('Webhooks')).toBe(false);
  await press(/^Usage/);
  await screen.findByTestId('developers-usage', {}, wait);
  await waitFor(() => lit(/^Usage/));
  await press(/^Make your first call/);
  await at(`${AT}/step/call`);
  await waitFor(() => lit(/^Make your first call/));
  await act(async () => router.back());
  await at(AT);
});

test('one key, one webhook and one app have a way back, and their part stays lit', async () => {
  onPad();
  await open(AT);
  await press(/^Keys/);
  await at(`${AT}/keys`);
  await act(async () => router.push(`${AT}/keys/${KEY}`));
  await screen.findByTestId('developers-key', {}, wait);
  lit(/^Keys/);
  expect(backOf('Bookings site')).toBe(true);
  await press(/^Webhooks/);
  await at(`${AT}/webhooks`);
  await act(async () => router.push(`${AT}/webhooks?id=${HOOK}`));
  await screen.findByTestId('developers-webhook', {}, wait);
  lit(/^Webhooks/);
  expect(backOf(/./)).toBe(true);
  await press(/^Apps/);
  await at(`${AT}/apps`);
  await act(async () => router.push(`${AT}/apps/${APP}`));
  await screen.findByTestId('developers-app', {}, wait);
  lit(/^Apps/);
  expect(backOf('Bridal Bookings')).toBe(true);
});

test('a message that was sent is under Webhooks', async () => {
  onPad();
  await open(`${AT}/sent/evt_1?hook=${HOOK}`);
  await waitFor(() => lit(/^Webhooks/), wait);
});

test('Live, chosen over the list, is what stands beside it too', async () => {
  onPad();
  await open(AT);
  await screen.findByTestId('developers-keys', {}, wait);
  await act(async () => barMenu('Test or live')!.choose('Live'));
  const beside = within(await screen.findByTestId('developers-keys', {}, wait));
  await beside.findByText('No live keys yet', {}, wait);
  await (await list()).findByText('Live keys take real money.', {}, wait);
});

test('Live, chosen with one test key open, leads to the live ones', async () => {
  onPad();
  await open(AT);
  await press(/^Webhooks/);
  await at(`${AT}/webhooks`);
  await act(async () => router.push(`${AT}/webhooks?id=${HOOK}`));
  await screen.findByTestId('developers-webhook', {}, wait);
  await act(async () => barMenu('Test or live')!.choose('Live'));
  await screen.findByTestId('developers-webhooks', {}, wait);
  expect(screen.queryByTestId('developers-webhook')).toBeNull();
  await (await list()).findByText('Live keys take real money.', {}, wait);
});

test('a key that was turned off is out of the count at once', async () => {
  onPad();
  await open(AT);
  await row(/^Keys\s*2$/);
  await press(/^Keys/);
  await at(`${AT}/keys`);
  await act(async () => router.push(`${AT}/keys/${KEY}`));
  const key = within(await screen.findByTestId('developers-key', {}, wait));
  await fireEvent.press(await key.findByRole('button', { name: 'Turn off' }));
  await choose(alert, 'Turn off');
  await row(/^Keys\s*1$/);
});

test('the field that searches the log is under its name, not beside it', async () => {
  onPad();
  await open(`${AT}/log`);
  await waitFor(() => {
    const fields = screen.container.queryAll(
      (one) => (one.type as unknown) === 'RNSSearchBar',
    );
    expect(fields.map((one) => one.props.placement)).toEqual(['stacked']);
  }, wait);
});

test('the tip button is a place of its own, with no list beside it', async () => {
  onPad();
  await open(AT);
  await press(/^Tip button/);
  await screen.findByTestId('tip-button', {}, wait);
  expect(chosen()).toEqual(['Tip button']);
  expect(screen.queryByTestId('list-pane')).toBeNull();
});

test('campaigns keep their own list in the same tab', async () => {
  onPad();
  await open(AT);
  await screen.findByTestId('developers-keys', {}, wait);
  await fireEvent.press(
    within(screen.getByTestId('sidebar')).getByLabelText('Campaigns'),
  );
  await at('/dashboard/campaigns');
  await waitFor(() => expect(screen.queryByTestId('developers')).toBeNull());
  expect(await screen.findByTestId('list-pane')).toBeTruthy();
});

test('not open to them, it says so over the whole page', async () => {
  answer('GET', '/overview', () => ({ status: 404, error: { code: 'X' } }));
  onPad();
  await open(AT);
  expect(
    await screen.findAllByText('Developer tools aren’t open yet', {}, wait),
  ).toHaveLength(1);
});

test('a window made narrow has the page alone, with its way back', async () => {
  onPad();
  await open(AT);
  await press(/^Usage/);
  await screen.findByTestId('developers-usage', {}, wait);
  await turn(430);
  expect(screen.queryByTestId('list-pane')).toBeNull();
  expect(backOf('Usage')).toBe(true);
});
