import '~/native/boot';
import { act, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { apiFetch } from '@/lib/session-client';
import type { FaceRead } from '~/native/face';
import { refused, stubServer } from './growing-server';
import { startOver } from './made-up';
import { flip, ROUTES, wordsOn } from './open';
import { button, press, type, words } from './seen';

// The fingerprint in the PIN's place on Android (ADR-0022): the iPhone's rules (face-pin.ios.test.tsx), with
// Android's own box, which says how much and where, and Android's words.
const phone = {
  kind: 'touch' as 'face' | 'touch' | 'either' | null,
  looks: true,
  /** They chose the box's own button. */
  types: false,
  kept: null as string | null,
  gone: false,
  asked: [] as (string | undefined)[][],
};
jest.mock('~/native/face', () => ({
  face: {
    kind: jest.fn(() => phone.kind),
    ask: jest.fn(async (...why: string[]) => {
      phone.asked.push(why);
      return phone.looks;
    }),
    keep: jest.fn(async (pin: string) => void (phone.kept = pin)),
    read: jest.fn(async (...why: string[]): Promise<FaceRead> => {
      if (phone.kept === null || phone.gone) return 'gone';
      phone.asked.push(why);
      if (phone.types) return 'type';
      return phone.looks ? { pin: phone.kept } : 'no';
    }),
    forget: jest.fn(async () => void (phone.kept = null)),
  },
}));

const server = stubServer();
const PIN = '4829';
const FIELD = 'Withdrawal PIN';
beforeEach(() => {
  localStorage.clear();
  Object.assign(phone, {
    kind: 'touch',
    looks: true,
    types: false,
    kept: null,
    gone: false,
    asked: [],
  });
});
const go = (path: string) => renderRouter(ROUTES, { initialUrl: path });
const later = (ms = 1000) =>
  act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const setPin = async () => {
  const set = await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: PIN },
  });
  expect(set.ok).toBe(true);
};
async function withFinger() {
  startOver();
  await setPin();
  localStorage.setItem(
    'tipme.face-pin',
    JSON.stringify({ who: 'adaeze', kept: true }),
  );
  phone.kept = PIN;
  server.sent = [];
}
const FINGER = 'Use your fingerprint';
/** The last page, with a finger to use: how is chosen there, and nothing is asked for before. */
const toChoice = async () => {
  await screen.findByLabelText('Amount to withdraw, in naira', undefined, {
    timeout: 4000,
  });
  await press('Continue');
  await button('Use PIN');
  await later();
  expect(phone.asked).toEqual([]);
  expect(screen.queryByLabelText(FIELD)).toBeNull();
};
const sent = () =>
  server.sent.filter((one) => one.url === '/v1/me/withdrawals');
const setOne = async () => {
  startOver();
  await go('/dashboard/withdraw');
  await press('Email me a code');
  await type('6-digit code', '123456');
  await type('New PIN', PIN);
  await type('Repeat your PIN', PIN);
};

test('offered once a PIN is set, in Android’s words', async () => {
  await setOne();
  await words('Use your fingerprint to withdraw?');
  await words('Your PIN still works if your fingerprint doesn’t.');
  await button('Use PIN only');
  await press('Use your fingerprint');
  await screen.findByLabelText('Amount to withdraw, in naira');
  expect(phone.asked).toEqual([['Use your fingerprint to withdraw']]);
  expect(phone.kept).toBe(PIN);
  expect(wordsOn(screen)).not.toMatch(/Touch ID|Face ID/);
});
test('a phone that only knows a face says that', async () => {
  phone.kind = 'face';
  await setOne();
  await words('Use Face Unlock to withdraw?');
});
test('a phone with both, which can’t say which is set up, names both', async () => {
  phone.kind = 'either';
  await setOne();
  await words('Use your fingerprint or face to withdraw?');
});
test('a phone with neither asks nothing', async () => {
  phone.kind = null;
  await setOne();
  await screen.findByLabelText('Amount to withdraw, in naira');
  expect(wordsOn(screen)).not.toMatch(/fingerprint|Face Unlock|PIN only/);
});

test('the phone’s box says how much and where, and a touch sends the PIN with no PIN boxes in sight', async () => {
  await withFinger();
  await go('/dashboard/withdraw');
  await toChoice();
  let answer = () => {};
  server.answers['POST /v1/me/withdrawals'] = () =>
    new Promise((done) => {
      answer = () => done(refused('WITHDRAWAL_PIN_LOCKED'));
    });
  await press(FINGER);
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]!.body).toMatchObject({ pin: PIN });
  expect(phone.asked).toEqual([
    [
      expect.stringMatching(/^Withdraw ₦[\d,.]+$/),
      expect.stringMatching(/^to .+ ••\d{4}$/),
    ],
  ]);
  await screen.findByLabelText('Sending');
  expect(screen.queryByLabelText(FIELD)).toBeNull();
  answer();
  await later();
});
test('“Use PIN” on the page: it is typed, and the finger is one press away', async () => {
  await withFinger();
  await go('/dashboard/withdraw');
  await toChoice();
  await words('Check and confirm');
  await press('Use PIN');
  await screen.findByLabelText(FIELD);
  await words('Enter PIN');
  await button('Forgot PIN?');
  await press(FINGER);
  await waitFor(() => expect(sent()).toHaveLength(1));
});
test('what was wrong with a typed PIN isn’t said once the finger is chosen', async () => {
  await withFinger();
  phone.looks = false;
  server.answers['POST /v1/me/withdrawals'] = () =>
    refused('WITHDRAWAL_PIN_WRONG');
  await go('/dashboard/withdraw');
  await toChoice();
  await press('Use PIN');
  await type(FIELD, '1111');
  await words(/That PIN isn’t right/);
  await press(FINGER);
  await button('Use PIN');
  expect(wordsOn(screen)).not.toMatch(/isn’t right/);
});
test('“Use PIN” in the phone’s box is the same choice', async () => {
  await withFinger();
  phone.types = true;
  await go('/dashboard/withdraw');
  await toChoice();
  await press(FINGER);
  await type(FIELD, PIN);
  await waitFor(() => expect(sent()).toHaveLength(1));
});
test('the box closed without a finger: nothing is sent, and both ways are still there', async () => {
  await withFinger();
  phone.looks = false;
  await go('/dashboard/withdraw');
  await toChoice();
  await press(FINGER);
  await later();
  expect(sent()).toHaveLength(0);
  await button('Use PIN');
  phone.looks = true;
  await press(FINGER);
  await waitFor(() => expect(sent()).toHaveLength(1));
});
test('a finger was added since: the PIN is typed, said why, and kept again', async () => {
  await withFinger();
  phone.gone = true;
  await go('/dashboard/withdraw');
  await toChoice();
  await press(FINGER);
  await screen.findByLabelText(FIELD);
  await words('Enter your PIN this time. Your fingerprint works after that.');
  expect(sent()).toHaveLength(0);
  expect(screen.queryByRole('button', { name: FINGER })).toBeNull();
  phone.gone = false;
  phone.kept = null;
  await type(FIELD, PIN);
  await waitFor(() => expect(phone.kept).toBe(PIN));
});
test('the PIN is another one now: said once, and never tried twice', async () => {
  await withFinger();
  phone.kept = '7391';
  server.answers['POST /v1/me/withdrawals'] = () =>
    refused('WITHDRAWAL_PIN_WRONG');
  await go('/dashboard/withdraw');
  await toChoice();
  await press(FINGER);
  await words('Your PIN has changed. Enter the new one.');
  await screen.findByLabelText(FIELD);
  await later();
  expect(sent()).toHaveLength(1);
  expect(phone.kept).toBeNull();
});

test('Sign-in and security: on, waiting for the PIN, and off again', async () => {
  startOver();
  await setPin();
  await go('/dashboard/settings/security');
  const one = () =>
    screen.findByRole(
      'switch',
      { name: /^Use your fingerprint to withdraw/ },
      { timeout: 4000 },
    );
  await flip(await one());
  await words(
    'Enter your PIN the next time you withdraw. Your fingerprint does it after that.',
  );
  await flip(await one());
  await waitFor(() =>
    expect(localStorage.getItem('tipme.face-pin')).toBeNull(),
  );
});
