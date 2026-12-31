import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { apiFetch } from '@/lib/session-client';
import { stubServer } from './growing-server';
import { startOver } from './made-up';
import { open, ROUTES } from './open';
import { offPad, onPad, turn } from './pad';
import { at, button, follow, press, type } from './seen';

// Escape on a keyboard closes what is in front (modules/menu-bar finds it, as VoiceOver's own way out does):
// the same as its cross or its back button, so it asks where they ask and waits where they wait.
const server = stubServer();
beforeEach(() => {
  localStorage.clear();
  startOver();
});
afterEach(() => {
  offPad();
  jest.restoreAllMocks();
});

const AMOUNT = 'Amount to withdraw, in naira';
type Host = ReturnType<typeof screen.getByLabelText>;
/**
 * React Native merges a view that draws nothing into the one it is in, and what it answers goes with it:
 * the one that hears Escape has to be there on the phone too (ViewShadowNode::initialize).
 */
function escape(from: Host) {
  let hears: Host | null = from;
  while (hears && !hears.props.onAccessibilityEscape) hears = hears.parent;
  const { testID, collapsable, accessible, accessibilityViewIsModal } =
    hears?.props ?? {};
  expect(
    Boolean(
      !hears ||
      testID ||
      collapsable === false ||
      accessible ||
      accessibilityViewIsModal,
    ),
  ).toBe(true);
  return fireEvent(from, 'accessibilityEscape');
}

async function toPin() {
  const set = await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: '4829' },
  });
  expect(set.ok).toBe(true);
  await renderRouter(ROUTES, { initialUrl: '/dashboard/withdraw' });
  await screen.findByLabelText(AMOUNT);
}

test('a withdrawal goes back a step at a time, and then closes', async () => {
  await toPin();
  await press('Continue');
  await escape(await screen.findByLabelText('Withdrawal PIN'));
  await waitFor(() =>
    expect(screen.queryByLabelText('Withdrawal PIN')).toBeNull(),
  );
  expect(screen).toHavePathname('/dashboard/withdraw');
  await escape(screen.getByLabelText(AMOUNT));
  await at('/dashboard');
});

test('while the money is on its way it does nothing', async () => {
  await toPin();
  server.answers['POST /v1/me/withdrawals'] = () =>
    new Promise<Response>(() => undefined);
  await press('Continue');
  await type('Withdrawal PIN', '4829');
  await escape(await screen.findByLabelText('Sending'));
  await act(async () => jest.advanceTimersByTimeAsync(500));
  screen.getByLabelText('Sending');
  expect(screen).toHavePathname('/dashboard/withdraw');
});

test('a sheet made of pages closes from its first, and goes back from the next', async () => {
  await open('/dashboard/more');
  await follow(/^Notifications/);
  await at('/dashboard/settings/notifications');
  await escape(screen.getByTestId('sheet-pages'));
  await at('/dashboard/more');
  await escape(screen.getByTestId('sheet-pages'));
  await at('/dashboard');
});

test('New campaign closes', async () => {
  await open('/dashboard/campaigns/new');
  await escape(await screen.findByLabelText('End of the link'));
  await waitFor(() =>
    expect(screen.queryByLabelText('End of the link')).toBeNull(),
  );
});

test('the code on the whole screen closes', async () => {
  await open('/dashboard/qr');
  await press('Show full screen');
  await escape(await button('Close'));
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull(),
  );
});

test('a sidebar over the page closes, one beside it does not', async () => {
  onPad();
  await open('/dashboard');
  const side = await screen.findByTestId('sidebar');
  await escape(side);
  screen.getByTestId('sidebar');
  await turn(834, 1210);
  await press('Show sidebar');
  await escape(await screen.findByTestId('sidebar'));
  await waitFor(() => expect(screen.queryByTestId('sidebar')).toBeNull());
});
