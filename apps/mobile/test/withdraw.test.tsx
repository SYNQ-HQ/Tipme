import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import type { WithdrawalRow } from '@tipme/contracts';
import { TextInput } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import { startOver } from './made-up';
import type { InputHandle } from '~/ui/field';
import { open, wordsOn, ROUTES } from './open';

const PIN = '4829';
const AMOUNT = 'Amount to withdraw, in naira';
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});

/** Every withdrawal asked for, and what the server is made to say to it. */
function watchWithdrawals(answer?: () => Promise<Response>) {
  const asked: { key: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST' && input.endsWith('/v1/me/withdrawals')) {
      asked.push({
        key: new Headers(init.headers).get('idempotency-key') ?? '',
        body: JSON.parse(init.body as string) as Record<string, unknown>,
      });
      if (answer) return answer();
    }
    return answerMadeUp(input, init);
  }) as typeof fetch;
  return asked;
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(button(name));
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);

/** Withdraw with a PIN already set. */
async function openWithPin(path = '/dashboard/withdraw') {
  startOver();
  const set = await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: PIN },
  });
  expect(set.ok).toBe(true);
  await renderRouter(ROUTES, { initialUrl: path });
}
async function toConfirm(pin = PIN) {
  await screen.findByLabelText(AMOUNT);
  await press('Continue');
  await type('Withdrawal PIN', pin);
}

test('a withdrawal goes from a first PIN to the history, and leaves the balance lower', async () => {
  await open('/dashboard/withdraw');
  await screen.findByText('Set a withdrawal PIN');
  // Nothing can be asked for before there is a PIN.
  expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  await press('Email me a code');
  await type('6-digit code', '12 34 56');
  await press('Continue');
  await type('New PIN', '1234');
  await press('Continue');
  expect(wordsOn(screen)).toContain('That PIN is too easy to guess.');
  await type('New PIN', PIN);
  await press('Continue');
  await type('Repeat your PIN', '4820');
  await press('Save PIN');
  expect(wordsOn(screen)).toContain('The two PINs don’t match. Try again.');
  await type('Repeat your PIN', PIN);
  await press('Save PIN');

  await type(AMOUNT, '');
  await type(AMOUNT, '20000');
  expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '20,000');
  expect(wordsOn(screen)).toContain('₦19,950');
  const asked = watchWithdrawals();
  await press('Continue');
  await type('Withdrawal PIN', PIN);
  await press('Withdraw ₦20,000');
  await screen.findByText(/₦19,950 is on its way|₦19,950 is leaving TipMe/);
  expect(asked).toHaveLength(1);
  expect(asked[0]?.body).toMatchObject({ amountMinor: '2000000', pin: PIN });
  expect(wordsOn(screen)).toContain('Taken from your balance');
  await press('Close');
  await waitFor(() => expect(wordsOn(screen)).toContain('₦52,400'));
  expect(wordsOn(screen)).toContain('Pretend bank ••0000');
});

test('two presses send one withdrawal, and the sheet stays open until the answer is back', async () => {
  await openWithPin();
  let answer: (response: Response) => void = () => undefined;
  const asked = watchWithdrawals(
    () => new Promise<Response>((resolve) => (answer = resolve)),
  );
  await toConfirm();
  const go = button('Withdraw ₦72,400');
  await fireEvent.press(go);
  await fireEvent.press(go);
  expect(asked).toHaveLength(1);
  expect(button('Sending…')).toBeBusy();
  await press('Close');
  await press('Change amount').catch(() => undefined);
  expect(screen.getByTestId('withdraw-confirm')).toBeTruthy();
  answer(
    new Response(
      JSON.stringify({ error: { code: 'WITHDRAWAL_PIN_WRONG', triesLeft: 3 } }),
      { status: 400, headers: { 'content-type': 'application/json' } },
    ),
  );
  await screen.findByText('That PIN isn’t right. 3 tries left.');
});

test('a wrong PIN says how many tries are left, and the fifth locks withdrawals', async () => {
  await openWithPin();
  await toConfirm('1111');
  for (const left of ['4 tries', '3 tries', '2 tries', '1 try']) {
    await type('Withdrawal PIN', '1111');
    await press('Withdraw ₦72,400');
    await screen.findByText(`That PIN isn’t right. ${left} left.`);
    // Typed again each time, never kept.
    expect(screen.getByLabelText('Withdrawal PIN')).toHaveProp('value', '');
  }
  await type('Withdrawal PIN', '1111');
  await press('Withdraw ₦72,400');
  await screen.findByText('Withdrawals are locked');
  expect(screen.queryByLabelText(AMOUNT)).toBeNull();
});

test('a connection lost while sending never says "failed", and trying again keeps the same key', async () => {
  await openWithPin();
  const asked = watchWithdrawals(() => Promise.reject(new TypeError('lost')));
  await toConfirm();
  await press('Withdraw ₦72,400');
  await screen.findByText('We couldn’t confirm your withdrawal');
  expect(wordsOn(screen)).toContain(
    'Check your dashboard before trying again.',
  );
  await toConfirm();
  await press('Withdraw ₦72,400');
  await waitFor(() => expect(asked).toHaveLength(2));
  expect(asked[0]?.key).not.toBe('');
  expect(asked[1]?.key).toBe(asked[0]?.key);
});

test('the PIN is hidden as it is typed and kept out of the phone’s password managers', async () => {
  await openWithPin();
  await toConfirm();
  const field = screen.getByLabelText('Withdrawal PIN');
  expect(field).toHaveProp('secureTextEntry', true);
  expect(field).toHaveProp('autoComplete', 'off');
  expect(field).toHaveProp('importantForAutofill', 'no');
  expect(field).not.toHaveProp('textContentType', 'password');
});

test('with amounts hidden, nothing on Withdraw gives one away', async () => {
  writeAmountsHidden(true);
  await openWithPin();
  await screen.findByLabelText(AMOUNT);
  expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '');
  await fireEvent.press(screen.getByRole('radio', { name: 'All of it' }));
  expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '••••');
  await press('Continue');
  await screen.findByLabelText('Withdrawal PIN');
  // The transfer fee is the same for everyone, so it may be read.
  expect(wordsOn(screen).match(/₦\d\S*/g)).toEqual(['₦50']);
});

test('forgetting the PIN leads to a new one, and withdrawals then wait a day', async () => {
  await openWithPin();
  await toConfirm();
  await press('Forgot PIN');
  await screen.findByText('Set a new PIN');
  await press('Email me a code');
  await type('6-digit code', '123456');
  await press('Continue');
  await type('New PIN', '9073');
  await press('Continue');
  await type('Repeat your PIN', '9073');
  await press('Save PIN');
  await screen.findByText(/^Withdrawals open /);
  expect(screen.queryByLabelText(AMOUNT)).toBeNull();
});

test('Home opens the same steps over itself', async () => {
  await openWithPin('/dashboard');
  await screen.findAllByText(/Femi/);
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Withdraw' }),
  );
  await screen.findByLabelText(AMOUNT);
  await toConfirm();
  await press('Withdraw ₦72,400');
  await screen.findByText(/₦72,350 is on its way|₦72,350 is leaving TipMe/);
  // Its sheet goes with the withdrawal's, and Home's balance has moved.
  const closes = screen.getAllByRole('button', { name: 'Close' });
  await fireEvent.press(closes.at(-1)!);
  await waitFor(() =>
    expect(screen.queryByTestId('withdraw-sheet')).toBeNull(),
  );
  await waitFor(() => expect(wordsOn(screen)).not.toContain('₦72,400'));
});

test('“Try again” on a withdrawal that failed goes back to the amount, ready to type', async () => {
  const failed: WithdrawalRow = {
    payoutId: '01a2afd1-0000-7000-8000-0000000000f1',
    requestedAt: '2026-12-27T09:00:00.000Z',
    paidAt: null,
    currency: 'NGN',
    amountMinor: '1000000',
    state: 'failed',
    bank: { bankName: 'Pretend bank', last4: '0000' },
    parts: null,
  };
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    init?.method !== 'POST' && /\/v1\/me\/withdrawals(\?|$)/.test(input)
      ? new Response(
          JSON.stringify({ data: { items: [failed], nextCursor: null } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      : answerMadeUp(input, init)) as typeof fetch;
  await openWithPin();
  const amount = await screen.findByLabelText(AMOUNT);
  await fireEvent.press(await screen.findByRole('button', { name: 'See why' }));
  await screen.findByText('Try again');
  const focus = jest.spyOn(TextInput.prototype as InputHandle, 'focus');
  focus.mockClear();
  await press('Try again');
  await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
  // The amount is the only field there is.
  expect(focus.mock.contexts[0]).toHaveProperty(
    'props.accessibilityLabel',
    amount.props.accessibilityLabel,
  );
});
