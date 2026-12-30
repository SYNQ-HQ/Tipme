import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { ActionSheetIOS } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { face, type FaceRead } from '~/native/face';
import { AT } from './business-help';
import { refused, stubServer } from './growing-server';
import { startOver } from './made-up';
import { flip, ROUTES, wordsOn } from './open';
import { at, button, press, type, words } from './seen';

// Face ID in the PIN's place (ADR-0022). The phone keeps the PIN behind the person's face; what is sent is still
// the PIN, and the server still asks for it every time.
/** What the phone would have: a face it knows, and what is kept behind it. */
const phone = {
  kind: 'face' as 'face' | 'touch' | null,
  /** What looking at it comes to. */
  looks: true,
  kept: null as string | null,
  /** Another face was added since: what was kept is gone. */
  gone: false,
  asked: [] as string[],
};
jest.mock('~/native/face', () => ({
  face: {
    kind: jest.fn(() => phone.kind),
    ask: jest.fn(async (why: string) => {
      phone.asked.push(why);
      return phone.looks;
    }),
    keep: jest.fn(async (pin: string) => void (phone.kept = pin)),
    read: jest.fn(async (why: string): Promise<FaceRead> => {
      if (phone.kept === null || phone.gone) return 'gone';
      phone.asked.push(why);
      return phone.looks ? { pin: phone.kept } : 'no';
    }),
    forget: jest.fn(async () => void (phone.kept = null)),
  },
}));

const server = stubServer();
const PIN = '4829';
const FIELD = 'Withdrawal PIN';
const SEND = 'POST /v1/me/withdrawals';
beforeEach(() => {
  localStorage.clear();
  Object.assign(phone, {
    kind: 'face',
    looks: true,
    kept: null,
    gone: false,
    asked: [],
  });
  jest.clearAllMocks();
});
afterEach(() => jest.restoreAllMocks());

const go = (path: string) => renderRouter(ROUTES, { initialUrl: path });
const setPin = async (pin = PIN) => {
  const set = await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin },
  });
  expect(set.ok).toBe(true);
};
/** A PIN set, and Face ID already in its place. */
async function withFace() {
  startOver();
  await setPin();
  localStorage.setItem(
    'tipme.face-pin',
    JSON.stringify({ who: 'adaeze', kept: true }),
  );
  phone.kept = PIN;
  server.sent = [];
}
const later = (ms = 1000) =>
  act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const toPin = async () => {
  await screen.findByLabelText('Amount to withdraw, in naira', undefined, {
    timeout: 4000,
  });
  await press('Continue');
  await screen.findByLabelText(FIELD);
};
const sent = () =>
  server.sent.filter((one) => one.url === '/v1/me/withdrawals');
const useFace = () =>
  screen.findByRole(
    'switch',
    { name: /^Use Face ID to withdraw/ },
    { timeout: 4000 },
  );
const nowOn = (on: boolean) =>
  waitFor(() =>
    expect(
      screen.getByRole('switch', { name: /^Use Face ID/ }).props
        .accessibilityState.checked,
    ).toBe(on),
  );

describe('asked once a PIN is set', () => {
  const setOne = async () => {
    startOver();
    await go('/dashboard/withdraw');
    await press('Email me a code');
    await type('6-digit code', '123456');
    await type('New PIN', PIN);
    await type('Repeat your PIN', PIN);
  };
  test('Use Face ID: the phone is asked, and keeps it', async () => {
    await setOne();
    await words('Use Face ID to withdraw?');
    await words('Your PIN still works if Face ID doesn’t.');
    expect(phone.kept).toBeNull();
    await press('Use Face ID');
    await screen.findByLabelText('Amount to withdraw, in naira');
    expect(phone.asked).toHaveLength(1);
    expect(phone.kept).toBe(PIN);
    // The page that asked is gone, and the next withdrawal looks for the face.
    await waitFor(() =>
      expect(wordsOn(screen)).not.toContain('Use Face ID to withdraw?'),
    );
    await toPin();
    await words(/Withdrawal/);
    await waitFor(() => expect(sent()).toHaveLength(1));
  });
  test('Use PIN only: nothing is kept, and nobody is asked', async () => {
    await setOne();
    await press('Use PIN only');
    await screen.findByLabelText('Amount to withdraw, in naira');
    expect(phone.kept).toBeNull();
    await toPin();
    await later();
    expect(phone.asked).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Use Face ID' })).toBeNull();
  });
  test('the face isn’t given: the question stays', async () => {
    phone.looks = false;
    await setOne();
    await press('Use Face ID');
    await later();
    await words('Use Face ID to withdraw?');
    expect(phone.kept).toBeNull();
  });
  test('a phone without it asks nothing', async () => {
    phone.kind = null;
    await setOne();
    await screen.findByLabelText('Amount to withdraw, in naira');
    expect(wordsOn(screen)).not.toMatch(/Face ID|PIN only/);
  });
  test('one with a fingerprint says so', async () => {
    phone.kind = 'touch';
    await setOne();
    await words('Use Touch ID to withdraw?');
  });
});

describe('sending', () => {
  test('a look sends the PIN, as typing it does', async () => {
    await withFace();
    await go('/dashboard/withdraw');
    await toPin();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]!.body).toMatchObject({ pin: PIN });
    expect(phone.asked).toEqual([expect.stringMatching(/^Withdraw ₦/)]);
    await words(/Withdrawal/);
  });
  test('looked away: it can be typed, or looked at again', async () => {
    await withFace();
    phone.looks = false;
    await go('/dashboard/withdraw');
    await toPin();
    await waitFor(() => expect(phone.asked).toHaveLength(1));
    await later();
    expect(sent()).toHaveLength(0);
    // It doesn't ask again by itself.
    expect(phone.asked).toHaveLength(1);
    phone.looks = true;
    await press('Use Face ID');
    await waitFor(() => expect(sent()).toHaveLength(1));
  });
  test('the PIN is another one now: what was kept goes, and the new one is kept once it is right', async () => {
    await withFace();
    phone.kept = '7391';
    await go('/dashboard/withdraw');
    await toPin();
    await words('Your PIN has changed. Enter the new one.');
    expect(phone.kept).toBeNull();
    expect(sent()).toHaveLength(1);
    // Never the same wrong one again: five of them lock withdrawals.
    await later();
    expect(sent()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Use Face ID' })).toBeNull();
    await type(FIELD, PIN);
    await waitFor(() => expect(phone.kept).toBe(PIN));
  });
  test('another face was added: the PIN is typed, and kept again', async () => {
    await withFace();
    phone.gone = true;
    await go('/dashboard/withdraw');
    await toPin();
    await later();
    expect(sent()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Use Face ID' })).toBeNull();
    phone.gone = false;
    phone.kept = null;
    await type(FIELD, PIN);
    await waitFor(() => expect(phone.kept).toBe(PIN));
  });
  test('a typed PIN that was refused, or that nobody answered, is never kept', async () => {
    await withFace();
    phone.kept = null;
    server.answers[SEND] = () => refused('WITHDRAWAL_PIN_WRONG');
    await go('/dashboard/withdraw');
    await toPin();
    await later();
    await type(FIELD, '1357');
    await waitFor(() => expect(sent()).toHaveLength(1));
    await later();
    server.answers[SEND] = () => refused('INTERNAL_ERROR', 500);
    await type(FIELD, '1357');
    await waitFor(() => expect(sent()).toHaveLength(2));
    await later();
    expect(face.keep).not.toHaveBeenCalled();
  });
  test('gone back before the look: nothing is sent', async () => {
    await withFace();
    let look: (read: FaceRead) => void = () => undefined;
    jest
      .mocked(face.read)
      .mockImplementationOnce(() => new Promise((done) => void (look = done)));
    await go('/dashboard/withdraw');
    await toPin();
    await later();
    expect(face.read).toHaveBeenCalledTimes(1);
    await fireEvent(
      screen.getByTestId('page:confirm'),
      'headerBackButtonClicked',
    );
    await waitFor(() => expect(screen.queryByLabelText(FIELD)).toBeNull());
    await act(async () => look({ pin: PIN }));
    await later();
    expect(sent()).toHaveLength(0);
  });
  test('it is another login’s: neither asked for nor sent', async () => {
    await withFace();
    localStorage.setItem(
      'tipme.face-pin',
      JSON.stringify({ who: 'zuri', kept: true }),
    );
    await go('/dashboard/withdraw');
    await toPin();
    await later();
    expect(phone.asked).toEqual([]);
    expect(sent()).toHaveLength(0);
  });
  test('a business’s share goes the same way', async () => {
    await withFace();
    await go(`${AT}/withdraw`);
    await toPin();
    await words(/On its way|Sent|₦/);
    await waitFor(() =>
      expect(
        server.sent.filter(
          (one) => /businesses\/.*\/withdrawals$/.test(one.url) && one.body,
        ),
      ).toHaveLength(1),
    );
  });
});

describe('Sign-in and security', () => {
  const PLACE = '/dashboard/settings/security';
  test('turned on there, it starts once the PIN has been right', async () => {
    startOver();
    await setPin();
    phone.kept = 'left by an app that was deleted';
    await go(PLACE);
    expect(await useFace()).not.toBeChecked();
    await flip(await useFace());
    await nowOn(true);
    expect(phone.asked).toHaveLength(1);
    expect(phone.kept).toBeNull();
    await words(
      'Enter your PIN the next time you withdraw. Face ID does it after that.',
    );
    await act(async () => router.dismissTo('/dashboard'));
    await act(async () => router.push('/dashboard/withdraw'));
    await toPin();
    await later();
    await type(FIELD, PIN);
    await waitFor(() => expect(phone.kept).toBe(PIN));
  });
  test('turned off, the phone forgets the PIN', async () => {
    await withFace();
    await go(PLACE);
    expect(await useFace()).toBeChecked();
    expect(wordsOn(screen)).not.toContain('the next time you withdraw');
    await flip(await useFace());
    await nowOn(false);
    expect(phone.kept).toBeNull();
  });
  test('the face isn’t given: it stays off', async () => {
    startOver();
    await setPin();
    phone.looks = false;
    await go(PLACE);
    await flip(await useFace());
    await later();
    expect(await useFace()).not.toBeChecked();
  });
  test('no PIN yet: no switch', async () => {
    startOver();
    await go(PLACE);
    await button('Withdrawal PIN, Not set');
    expect(screen.queryByRole('switch', { name: /Face ID/ })).toBeNull();
  });
  test('a phone without it: no switch', async () => {
    phone.kind = null;
    startOver();
    await setPin();
    await go(PLACE);
    await button('Withdrawal PIN, On');
    expect(screen.queryByRole('switch', { name: /Face ID/ })).toBeNull();
  });
});

test('signed out, the phone forgets the PIN', async () => {
  await withFace();
  jest
    .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
    .mockImplementation((_options, choose) => void choose(0));
  await go('/dashboard/more');
  await press('Sign out');
  await at('/start');
  expect(phone.kept).toBeNull();
  expect(localStorage.getItem('tipme.face-pin')).toBeNull();
});
test('found signed out, the phone forgets it too', async () => {
  await withFace();
  server.answers['GET /v1/me/profile'] = () => refused('UNAUTHENTICATED', 401);
  await go('/dashboard');
  await at('/start');
  await waitFor(() => expect(phone.kept).toBeNull());
});
