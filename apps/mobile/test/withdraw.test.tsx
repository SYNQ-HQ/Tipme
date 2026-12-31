import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import type {
  CollectBankView,
  CollectStatusView,
  WithdrawalRow,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { renderRouter, screen } from 'expo-router/testing-library';

import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { startOver } from './made-up';
import { ROUTES, wordsOn } from './open';
import { canLeave, goBack } from './steps';
import { Ask } from '~/ui/ask';
import { typeSearch } from './typed-search';

// Withdrawing on the iPhone (the board, batches 20 and 23): one sheet from start to finish, whose steps slide
// in inside it. What the last digit completes is sent by it: there is no button after a code or a PIN.
const server = stubServer();
const PIN = '4829';
const AMOUNT = 'Amount to withdraw, in naira';
const SEND = 'POST /v1/me/withdrawals';
beforeEach(() => localStorage.clear());
afterEach(() => {
  writeAmountsHidden(false);
  jest.restoreAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
const sent = (url: string) => server.sent.filter((one) => one.url === url);
const withdrawals = () => sent('/v1/me/withdrawals');
/** The phone's own back: its button, or a finger from the edge. */
const back = goBack;

/** Withdraw with a PIN already set. */
async function openWithPin(path = '/dashboard/withdraw') {
  startOver();
  const set = await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: PIN },
  });
  expect(set.ok).toBe(true);
  server.sent = [];
  await renderRouter(ROUTES, { initialUrl: path });
}
async function toPin() {
  await screen.findByLabelText(AMOUNT);
  await press('Continue');
  await screen.findByLabelText('Withdrawal PIN');
}

describe('how much', () => {
  test('opens on everything there is, and the first digit starts a new amount', async () => {
    await openWithPin();
    const field = await screen.findByLabelText(AMOUNT);
    expect(field).toHaveProp('value', '₦72,400');
    expect(wordsOn(screen)).toMatch(/₦72,400\s+ready/);
    expect(wordsOn(screen)).toContain('₦72,350');
    // As the phone sends it: what was there, with the digit after it.
    await fireEvent.changeText(field, '₦72,4002');
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦2');
    await fireEvent.changeText(field, '₦20');
    await fireEvent.changeText(field, '₦20000');
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦20,000');
    expect(wordsOn(screen)).toContain('₦19,950');
  });
  test('too much is said at once, too little once typing stops, and neither can go on', async () => {
    await openWithPin();
    await type(AMOUNT, '₦900000');
    await screen.findByText(/^That’s more than your balance of/);
    expect(button('Continue')).toBeDisabled();
    await type(AMOUNT, '₦5');
    expect(screen.queryByText(/The smallest withdrawal/)).toBeNull();
    await screen.findByText(/^The smallest withdrawal is ₦/);
    expect(button('Continue')).toBeDisabled();
  });
  test('a quarter, a half or all of it', async () => {
    await openWithPin();
    await fireEvent.press(await screen.findByRole('radio', { name: '25%' }));
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦18,100');
    await fireEvent.press(screen.getByRole('radio', { name: 'All' }));
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦72,400');
  });
  test('with amounts hidden, nothing gives one away', async () => {
    writeAmountsHidden(true);
    await openWithPin();
    expect(await screen.findByLabelText(AMOUNT)).toHaveProp('value', '₦');
    await fireEvent.press(screen.getByRole('radio', { name: 'All' }));
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '₦••••');
    await toPin();
    // The transfer fee is the same for everyone, so it may be read.
    expect(new Set(wordsOn(screen).match(/₦\d\S*/g) ?? [])).toEqual(new Set());
  });
});

describe('the PIN', () => {
  test('its fourth digit sends one withdrawal, whatever else is typed, and the sheet stays until the answer', async () => {
    await openWithPin();
    let answer: (response: Response) => void = () => undefined;
    server.answers[SEND] = () =>
      new Promise<Response>((resolve) => (answer = resolve));
    await toPin();
    expect(wordsOn(screen)).toContain('₦72,350');
    await type('Withdrawal PIN', '482');
    expect(withdrawals()).toHaveLength(0);
    await type('Withdrawal PIN', PIN);
    await type('Withdrawal PIN', '48');
    await type('Withdrawal PIN', PIN);
    expect(withdrawals()).toHaveLength(1);
    expect(withdrawals()[0]?.body).toMatchObject({
      amountMinor: '7240000',
      pin: PIN,
    });
    screen.getByLabelText('Sending');
    expect(canLeave()).toBe(false);
    await act(async () =>
      answer(
        json(
          {
            error: { code: 'WITHDRAWAL_PIN_WRONG', message: '', triesLeft: 3 },
          },
          400,
        ),
      ),
    );
    await screen.findByText('That PIN isn’t right. 3 tries left.');
    // Typed again, never kept.
    expect(screen.getByLabelText('Withdrawal PIN')).toHaveProp('value', '');
    expect(canLeave()).toBe(true);
    // The phone's field can still hold the four when the next digit comes: that is no second try.
    await type('Withdrawal PIN', `${PIN}1`);
    expect(screen.getByLabelText('Withdrawal PIN')).toHaveProp('value', '1');
    expect(withdrawals()).toHaveLength(1);
  });
  test('the fifth wrong one locks withdrawals', async () => {
    await openWithPin();
    await toPin();
    for (const left of ['4 tries', '3 tries', '2 tries', '1 try']) {
      await type('Withdrawal PIN', '1111');
      await screen.findByText(`That PIN isn’t right. ${left} left.`);
    }
    await type('Withdrawal PIN', '1111');
    await screen.findByText('Withdrawals are locked');
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
    button('Email me a code');
  });
  test('is hidden as it is typed, and kept out of the phone’s password managers', async () => {
    await openWithPin();
    await toPin();
    const field = screen.getByLabelText('Withdrawal PIN');
    expect(field).toHaveProp('secureTextEntry', true);
    expect(field).toHaveProp('autoComplete', 'off');
    expect(field).not.toHaveProp('textContentType', 'password');
  });
  test('forgotten: it is said first that withdrawals then wait, and they do', async () => {
    const ask = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
    await openWithPin();
    await toPin();
    await press('Forgot PIN?');
    const [, words, buttons] = ask.mock.calls[0] ?? [];
    expect(words).toContain('24 hours');
    await act(async () => buttons?.at(-1)?.onPress?.());
    await type('6-digit code', '123456');
    await type('New PIN', '9073');
    await type('Repeat your PIN', '9073');
    await screen.findByText(/^Withdrawals open /);
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  });
});

test('a new PIN that is still waiting can be changed again, from Security', async () => {
  startOver();
  server.answers['GET /v1/me/withdrawal-pin'] = () =>
    json({
      data: {
        required: true,
        set: true,
        locked: false,
        triesLeft: 5,
        withdrawalsFrom: new Date(Date.now() + 20 * 3_600_000).toISOString(),
        resetFrom: null,
      },
    });
  const ask = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
  await renderRouter(ROUTES, { initialUrl: '/dashboard/settings/security' });
  await press(/^Withdrawal PIN/);
  await screen.findByText(/^Withdrawals open /);
  await press('Change it again');
  expect(ask.mock.calls[0]?.[0]).toBe('Set a new PIN?');
  ask.mockRestore();
});

test('from a first PIN to the money on its way, and the balance lower', async () => {
  startOver();
  await renderRouter(ROUTES, { initialUrl: '/dashboard/withdraw' });
  await screen.findByText('Set a withdrawal PIN');
  // Nothing can be asked for before there is a PIN.
  expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  await press('Email me a code');
  await type('6-digit code', '12 34 56');
  await type('New PIN', '1234');
  await screen.findByText('That PIN is too easy to guess. Try another.');
  expect(screen.getByLabelText('New PIN')).toHaveProp('value', '');
  await type('New PIN', PIN);
  await type('Repeat your PIN', '4820');
  await screen.findByText('The two PINs don’t match. Try again.');
  await type('Repeat your PIN', PIN);
  await screen.findByLabelText(AMOUNT);
  await waitFor(() => expect(screen.queryByLabelText('New PIN')).toBeNull());

  await type(AMOUNT, '₦20000');
  await toPin();
  await type('Withdrawal PIN', PIN);
  await screen.findByText(/₦19,950 is on its way|is leaving TipMe/);
  expect(withdrawals()).toHaveLength(1);
  expect(wordsOn(screen)).toContain('From your balance ₦20,000');
  expect(wordsOn(screen)).toContain('Transfer fee ₦50');
  // Done: there is no way back to sending it again.
  expect(barButton('Close')).toBeNull();
  await barButton('Done')?.press();
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
  await waitFor(() => expect(wordsOn(screen)).toContain('₦52,400'));
});

test('a connection lost while sending never says it failed, and trying again keeps the same key', async () => {
  await openWithPin();
  const keys: string[] = [];
  const plain = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' && url.endsWith('/v1/me/withdrawals')) {
      keys.push(new Headers(init.headers).get('idempotency-key') ?? '');
      throw new TypeError('lost');
    }
    return plain(url, init);
  }) as typeof fetch;
  await toPin();
  await type('Withdrawal PIN', PIN);
  await screen.findByText('We couldn’t confirm your withdrawal');
  expect(screen.queryByLabelText('Withdrawal PIN')).toBeNull();
  await toPin();
  await type('Withdrawal PIN', PIN);
  await waitFor(() => expect(keys).toHaveLength(2));
  expect(keys[0]).not.toBe('');
  expect(keys[1]).toBe(keys[0]);
});

describe('following one', () => {
  const row = (more: Partial<WithdrawalRow>): WithdrawalRow => ({
    payoutId: '01a2afd1-0000-7000-8000-0000000000f1',
    requestedAt: '2026-12-27T09:00:00.000Z',
    paidAt: null,
    currency: 'NGN',
    amountMinor: '1000000',
    state: 'failed',
    bank: { bankName: 'Pretend bank', last4: '0000' },
    parts: null,
    ...more,
  });
  const follow = async (one: WithdrawalRow) => {
    server.answers['GET /v1/me/withdrawals'] = () =>
      json({ data: { items: [one], nextCursor: null } });
    await openWithPin(`/dashboard/withdraw?follow=${one.payoutId}`);
  };
  test('one that failed says the money is back, and leads to the bank it was sent to', async () => {
    await follow(row({}));
    await screen.findByText(/didn’t reach your bank/);
    // Never the amount for a moment first.
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
    expect(wordsOn(screen)).toContain('Back in your balance ₦10,000');
    expect(barButton('Close')).not.toBeNull();
    await press('Check bank details');
    await screen.findByText('Change bank account');
    expect(wordsOn(screen)).toContain('Adaeze Okon');
    // Under it is the amount: once the bank is right, it can be sent again.
    await back();
    await screen.findByLabelText(AMOUNT);
  });
  test('one being checked says so, and where to ask', async () => {
    await follow(row({ state: 'in_review' }));
    await screen.findByText(/₦10,000 is being checked/);
    await screen.findByText('Get help with this');
  });
});

describe('the bank', () => {
  const choose = async (name: string) => {
    await typeSearch(name.slice(0, 3));
    await press(name);
  };
  test('is changed inside the same sheet: the bank, the number, the name it has, and a code', async () => {
    await openWithPin();
    await screen.findByLabelText(AMOUNT);
    await press(/^To/);
    await press('Change bank account');
    await choose('Kuda');
    await type('Account number', '01 2345 6789');
    await screen.findByText('Adaeze Okon');
    await press('Continue');
    server.answers['PUT /v1/me/payout-destination'] = () =>
      refused('CODE_INVALID', 400);
    await type('6-digit code', '111111');
    await screen.findByText(/That code isn’t right/);
    server.answers = {};
    await type('6-digit code', '222222');
    await screen.findByText('Kuda ••6789');
    expect(sent('/v1/me/payout-destination').at(-1)?.body).toEqual({
      bankCode: '50211',
      accountNumber: '0123456789',
      accountName: 'Adaeze Okon',
      emailCode: '222222',
    });
    expect(screen.queryByLabelText('6-digit code')).toBeNull();
  });
  test('can’t be changed for a while after the sign-in email was, and until when is said', async () => {
    server.answers['GET /v1/me/payout-destination'] = () =>
      json({
        data: {
          destination: {
            bankName: 'Pretend bank',
            last4: '0000',
            status: 'usable',
            accountName: 'Adaeze Okon',
          },
          bankChangesFrom: '2099-01-02T09:00:00.000Z',
        },
      });
    await openWithPin();
    await screen.findByLabelText(AMOUNT);
    await press(/^To/);
    await screen.findByText(/^You can change it from /);
    expect(
      screen.queryByRole('button', { name: 'Change bank account' }),
    ).toBeNull();
  });

  const COLLECT: CollectStatusView = {
    mode: 'collect',
    verified: false,
    heldMinor: '0',
    keptMinor: '485000',
    onItsWayMinor: '0',
    refundHeldMinor: '0',
    firstWaitingAt: null,
    paused: false,
    pausedReason: null,
    pauseOn: null,
    firstWithdrawalCapMinor: null,
    dailyLimitMinor: null,
    newAccountDelay: null,
    allowanceMinor: '5000000',
    allowanceLeftMinor: '5000000',
    bank: null,
    readdBank: false,
    disputeHeldMinor: '0',
  };
  const SAVED: CollectBankView = {
    state: 'verified',
    last4: '6789',
    bankName: 'Kuda',
    accountName: 'ADAEZE OKON',
    nameCheckPassed: true,
  };
  const collects = (status: CollectStatusView) => {
    let now = status;
    server.answers['GET /v1/me/collect'] = () => json({ data: now });
    server.answers['POST /v1/me/collect/bank/lookup'] = () =>
      json({ data: { bankName: 'ADAEZE N OKON' } });
    server.answers['POST /v1/me/collect/bank'] = () => {
      now = { ...COLLECT, verified: true, bank: SAVED };
      return json({ data: { state: 'verified' } });
    };
  };
  test('the first one, where TipMe collects: the name they gave, the one the bank has, and a code', async () => {
    collects(COLLECT);
    await openWithPin();
    await screen.findByText('Where should your money go?');
    await press('Choose bank');
    await choose('Kuda');
    await type('First name', ' Adaeze ');
    await type('Last name', 'Okon');
    await type('Account number', '0123456789');
    await press('Continue');
    await screen.findByText('ADAEZE N OKON');
    expect(sent('/v1/me/collect/bank/lookup')).toHaveLength(1);
    // Nothing is sent to be saved before they say the name is theirs.
    expect(sent('/v1/me/payout-destination/code')).toHaveLength(0);
    await press('This is me');
    await type('6-digit code', '482913');
    await waitFor(() => expect(sent('/v1/me/collect/bank')).toHaveLength(1));
    expect(sent('/v1/me/collect/bank')[0]?.body).toEqual({
      legalName: { first: 'Adaeze', last: 'Okon' },
      bankCode: '50211',
      accountNumber: '0123456789',
      confirmed: true,
      emailCode: '482913',
    });
    await screen.findByText(COLLECT_COPY.verified);
    expect(screen.queryByLabelText('First name')).toBeNull();
  });
  test('a name that doesn’t match is said at the number, and nothing is saved', async () => {
    collects(COLLECT);
    server.answers['POST /v1/me/collect/bank'] = () =>
      refused('NAME_MISMATCH', 422);
    await openWithPin();
    await press('Choose bank');
    await choose('Kuda');
    await type('First name', 'Adaeze');
    await type('Last name', 'Okon');
    await type('Account number', '0123456789');
    await press('Continue');
    await press('This is me');
    await type('6-digit code', '482913');
    await screen.findByText(COLLECT_COPY.nameMismatch);
    expect(screen.queryByLabelText('6-digit code')).toBeNull();
    expect(screen.getByLabelText('First name')).toHaveProp('value', 'Adaeze');
  });
  test('one still being checked says so, and can be asked about again', async () => {
    collects({ ...COLLECT, bank: { ...SAVED, state: 'checking' } });
    await openWithPin();
    await screen.findByText(COLLECT_COPY.checking);
    await press('Check again');
  });
});

test('Home opens it over itself, and a link to it has Home under it', async () => {
  await openWithPin('/dashboard');
  await screen.findAllByText(/Femi/);
  await press('Withdraw');
  await screen.findByLabelText(AMOUNT);
  expect(screen).toHavePathname('/dashboard/withdraw');
  await barButton('Close')?.press();
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});
