import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { screen } from 'expo-router/testing-library';
import { AppState, Linking, Platform } from 'react-native';
import type { PhoneAlertChoices } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { json, refused, stubServer } from './growing-server';
import { flip, open, wordsOn } from './open';

// The made-up phone (setup.ts) gives way to the real one, with Apple's half of it acted out here.
jest.mock('~/alerts/phone', () => jest.requireActual('~/alerts/phone'));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getDevicePushTokenAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  setNotificationHandler: jest.fn(),
  addPushTokenListener: jest.fn(),
  useLastNotificationResponse: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
  AndroidImportance: { DEFAULT: 5 },
}));
const native = jest.mocked(Notifications);
const URL = '/v1/me/phone-alerts';
const TOKEN = 'made-up-address-of-this-phone';
const server = stubServer();
const ON: PhoneAlertChoices = {
  tips: true,
  withdrawals: true,
  account: true,
  details: false,
};
const OFFER = 'Know when a tip arrives';
const sent = () => server.sent.filter((one) => one.url === URL);

let rolled: ((token: { type: string; data: string }) => void) | null = null;
const allowed = (granted: boolean, canAskAgain = true) =>
  ({ granted, canAskAgain, status: 'x', expires: 'never' }) as never;
/** What TipMe's server keeps for this phone, kept here. */
function serverHas(phone: PhoneAlertChoices | null, available = true) {
  let now = phone;
  server.answers[`GET ${URL}`] = () =>
    json({ data: { available, phone: now } });
  server.answers[`PUT ${URL}`] = () => {
    const said = sent().at(-1)!.body as Partial<PhoneAlertChoices>;
    const { tips, withdrawals, account, details } = { ...ON, ...now, ...said };
    now = { tips, withdrawals, account, details };
    return json({ data: { available, phone: now } });
  };
  server.answers[`DELETE ${URL}`] = () => {
    now = null;
    return new Response(null, { status: 204 });
  };
}
const tapped = (data: unknown) =>
  native.useLastNotificationResponse.mockReturnValue({
    notification: { request: { identifier: 'one', content: { data } } },
  } as never);
const toggle = async (name: RegExp) =>
  flip(await screen.findByRole('switch', { name }));

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  rolled = null;
  native.getPermissionsAsync.mockResolvedValue(allowed(false));
  native.requestPermissionsAsync.mockResolvedValue(allowed(true));
  native.getDevicePushTokenAsync.mockResolvedValue({
    type: Platform.OS,
    data: TOKEN,
  } as never);
  native.useLastNotificationResponse.mockReturnValue(null);
  native.addPushTokenListener.mockImplementation((listener) => {
    rolled = listener as never;
    return { remove: () => (rolled = null) } as never;
  });
  serverHas(null);
});

test('Home offers it once tips have come, and Turn on asks the phone and tells our server', async () => {
  await open('/dashboard');
  await screen.findByText(OFFER);
  expect(native.requestPermissionsAsync).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Turn on' }));
  await waitFor(() =>
    expect(sent()).toEqual([
      { url: URL, body: { platform: Platform.OS, token: TOKEN } },
    ]),
  );
  await waitFor(() => expect(screen.queryByText(OFFER)).toBeNull());
});
test('nobody is asked before their first tip', async () => {
  const [money, activity] = [
    await apiFetch<object>('/v1/me/dashboard'),
    await apiFetch<unknown[]>('/v1/me/activity'),
  ];
  if (!money.ok || !activity.ok) throw new Error('there is no Home');
  const none = Object.fromEntries(
    Object.entries(money.data).map(([key, value]) => [
      key,
      typeof value === 'string' && /^\d+$/.test(value) ? '0' : value,
    ]),
  );
  server.answers['GET /v1/me/dashboard'] = () => json({ data: none });
  server.answers['GET /v1/me/activity'] = () => json({ data: [] });
  await open('/dashboard');
  await screen.findByText(/to get your first tip/);
  expect(screen.queryByText(OFFER)).toBeNull();
});
test('Not now is remembered on this phone', async () => {
  await open('/dashboard');
  await fireEvent.press(await screen.findByRole('button', { name: 'Not now' }));
  expect(screen.queryByText(OFFER)).toBeNull();
  await screen.unmount();
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(screen.queryByText(OFFER)).toBeNull();
  expect(sent()).toEqual([]);
});
test('while TipMe sends none, nothing is asked, shown or read from the phone', async () => {
  serverHas(null, false);
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(screen.queryByText(OFFER)).toBeNull();
  await screen.unmount();
  await open('/dashboard/settings/notifications');
  await screen.findByRole('switch', { name: 'Each tip' });
  expect(screen.queryByText('On this phone')).toBeNull();
  expect(native.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(native.getDevicePushTokenAsync).not.toHaveBeenCalled();
  expect(sent()).toEqual([]);
});
test('saying no to the phone leaves it off, and says where to change it', async () => {
  native.requestPermissionsAsync.mockImplementation(async () => {
    native.getPermissionsAsync.mockResolvedValue(allowed(false, false));
    return allowed(false, false);
  });
  await open('/dashboard');
  await screen.findByText(OFFER);
  await fireEvent.press(screen.getByRole('button', { name: 'Turn on' }));
  await screen.findAllByText(/in your phone’s settings/);
  await waitFor(() => expect(screen.queryByText(OFFER)).toBeNull());
  expect(sent()).toEqual([]);
});

test('Settings turns it on, changes each kind, and turns it off', async () => {
  native.requestPermissionsAsync.mockImplementation(async () => {
    native.getPermissionsAsync.mockResolvedValue(allowed(true));
    return allowed(true);
  });
  await open('/dashboard/settings/notifications');
  await screen.findByRole('switch', { name: /^Notifications on this phone/ });
  expect(screen.queryByRole('switch', { name: /^Withdrawals/ })).toBeNull();
  await toggle(/^Notifications on this phone/);
  const details = await screen.findByRole('switch', {
    name: /^Show names and amounts/,
  });
  // The lock screen gives nothing away until they say so. Only Apple writes it with capitals.
  expect(details).not.toBeChecked();
  expect(
    screen.getByText(
      Platform.OS === 'ios'
        ? 'Names and amounts stay off the Lock Screen.'
        : 'Names and amounts stay off the lock screen.',
    ),
  ).toBeOnTheScreen();
  expect(screen.getByRole('switch', { name: /^Withdrawals/ })).toBeChecked();
  await toggle(/^Withdrawals/);
  await waitFor(() =>
    expect(sent().at(-1)!.body).toEqual({
      platform: Platform.OS,
      token: TOKEN,
      withdrawals: false,
    }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('switch', { name: /^Withdrawals/ }),
    ).not.toBeChecked(),
  );
  await toggle(/^Notifications on this phone/);
  await waitFor(() =>
    expect(screen.queryByRole('switch', { name: /^Withdrawals/ })).toBeNull(),
  );
  expect(sent().at(-1)!.body).toBeNull();
});
test('a change our server didn’t take is not shown as made', async () => {
  serverHas(ON);
  native.getPermissionsAsync.mockResolvedValue(allowed(true));
  await open('/dashboard/settings/notifications');
  await screen.findByRole('switch', { name: /^Withdrawals/ });
  server.answers[`PUT ${URL}`] = () => refused('INTERNAL_ERROR');
  await toggle(/^Withdrawals/);
  await screen.findByText(/couldn’t save/);
  expect(screen.getByRole('switch', { name: /^Withdrawals/ })).toBeChecked();
});
test('blocked in the phone’s own settings: says so, and opens them', async () => {
  serverHas(ON);
  native.getPermissionsAsync.mockResolvedValue(allowed(false, false));
  const settings = jest
    .spyOn(Linking, 'openSettings')
    .mockResolvedValue(undefined);
  await open('/dashboard/settings/notifications');
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Open phone settings' }),
  );
  expect(settings).toHaveBeenCalled();
  expect(screen.queryByRole('switch', { name: /^Withdrawals/ })).toBeNull();
});
test('allowed again in the phone’s settings: seen on the way back', async () => {
  const heard: ((state: string) => void)[] = [];
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      heard.push(listener as never);
      return { remove() {} } as never;
    });
  serverHas(ON);
  native.getPermissionsAsync.mockResolvedValue(allowed(false, false));
  await open('/dashboard/settings/notifications');
  await screen.findByRole('button', { name: 'Open phone settings' });
  native.getPermissionsAsync.mockResolvedValue(allowed(true));
  await act(async () => heard.forEach((listener) => listener('active')));
  await screen.findByRole('switch', { name: /^Withdrawals/ });
});

test('each opening tells our server the phone’s address, without asking anyone', async () => {
  serverHas(ON);
  native.getPermissionsAsync.mockResolvedValue(allowed(true));
  await open('/dashboard');
  await waitFor(() =>
    expect(sent()).toEqual([
      { url: URL, body: { platform: Platform.OS, token: TOKEN } },
    ]),
  );
  expect(native.requestPermissionsAsync).not.toHaveBeenCalled();
  // Apple gave the phone a new one while the app was open.
  await act(async () => rolled?.({ type: Platform.OS, data: `${TOKEN}-2` }));
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]!.body).toEqual({
    platform: Platform.OS,
    token: `${TOKEN}-2`,
  });
});
test('a new address is kept to the phone while it is off here', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await act(async () => rolled?.({ type: Platform.OS, data: `${TOKEN}-2` }));
  expect(sent()).toEqual([]);
});

test('a tap opens what it was about, once', async () => {
  tapped({ kind: 'withdrawals', href: '/dashboard/earnings' });
  await open('/dashboard');
  await waitFor(() => expect(screen).toHavePathname('/dashboard/earnings'));
  expect(native.clearLastNotificationResponse).toHaveBeenCalled();
});
test.each([
  [{ kind: 'tips', href: 'https://example.com/' }],
  [{ kind: 'tips', href: '/ops/switches' }],
  [{ kind: 'tips', href: 'tel:0800' }],
  [{ kind: 'tips' }],
  [null],
])(
  'a tap that leads anywhere but a screen of ours opens none: %j',
  async (data) => {
    tapped(data);
    const out = jest.spyOn(Linking, 'openURL');
    await open('/dashboard');
    await screen.findAllByText(/Femi/);
    expect(screen).toHavePathname('/dashboard');
    expect(out).not.toHaveBeenCalled();
  },
);

test('with the app open, a tip is left to the app’s own moment', async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
  const { handleNotification } =
    native.setNotificationHandler.mock.calls.at(-1)![0]!;
  const shown = async (kind: string) =>
    (
      await handleNotification({
        request: { content: { data: { kind } } },
      } as never)
    ).shouldShowBanner;
  expect(await shown('tips')).toBe(false);
  expect(await shown('withdrawals')).toBe(true);
  expect(await shown('account')).toBe(true);
});
test('a phone that couldn’t get an address says so and stays off', async () => {
  native.getDevicePushTokenAsync.mockRejectedValue(new Error('no answer'));
  await open('/dashboard');
  await screen.findByText(OFFER);
  await fireEvent.press(screen.getByRole('button', { name: 'Turn on' }));
  await screen.findAllByText(/couldn’t turn on notifications/);
  expect(sent()).toEqual([]);
  expect(wordsOn(screen)).toContain(OFFER);
});
