import '~/native/boot';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { Ask } from '~/ui/ask';
import { json, stubServer } from './growing-server';
import { startOver } from './made-up';
import { ROUTES } from './open';

// Withdrawing on Android, as the board has it (batches 32 and 33). What it does is the same on both phones and is
// tested in withdraw.test.tsx; this is what only Android shows.

const server = stubServer();
const PIN = '4829';
const AMOUNT = 'Amount to withdraw, in naira';
const RED = '#ba1a1a';
const PURPLE = '#7a32f9';
beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
const hidden = { includeHiddenElements: true };
const edges = () =>
  screen
    .getAllByTestId('pin-box', hidden)
    .map((one) => StyleSheet.flatten(one.props.style).borderColor);

async function openWithPin(path = '/dashboard/withdraw') {
  startOver();
  await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: PIN },
  });
  await renderRouter(ROUTES, { initialUrl: path });
}
async function toPin() {
  await screen.findByLabelText(AMOUNT);
  await press('Continue');
  await screen.findByLabelText('Withdrawal PIN');
}
const FAILED = {
  payoutId: '01a2afd1-0000-7000-8000-0000000000f1',
  requestedAt: '2026-12-27T09:00:00.000Z',
  paidAt: null,
  currency: 'NGN',
  amountMinor: '1000000',
  state: 'failed',
  bank: { bankName: 'Pretend bank', last4: '0000' },
  parts: null,
};

test('the amount is a box with its name on it, red while it can’t be', async () => {
  await openWithPin();
  await screen.findByLabelText(AMOUNT);
  const box = screen.getByTestId('amount-box');
  expect(within(box).getByText('Amount', hidden)).toBeTruthy();
  expect(within(box).getByLabelText(AMOUNT)).toBeOnTheScreen();
  expect(box).toHaveStyle({ borderColor: PURPLE });
  await type(AMOUNT, '₦9,999,999');
  await waitFor(() =>
    expect(screen.getByTestId('amount-box')).toHaveStyle({ borderColor: RED }),
  );
});

test('a wrong PIN turns its four boxes red, until the next digit', async () => {
  await openWithPin();
  await toPin();
  expect(edges()).toHaveLength(4);
  await type('Withdrawal PIN', '4830');
  await screen.findByText(/That PIN isn.t right/);
  expect(edges()).toEqual([RED, RED, RED, RED]);
  await type('Withdrawal PIN', '4');
  expect(edges()).not.toContain(RED);
});

test('a PIN that is too easy is said, but nothing is red: it was not wrong', async () => {
  startOver();
  jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
  await renderRouter(ROUTES, { initialUrl: '/dashboard/withdraw' });
  await press('Email me a code');
  await type('6-digit code', '123456');
  await type('New PIN', '1234');
  await screen.findByText(/too easy to guess/);
  expect(edges()).not.toContain(RED);
});

test('the emailed code is one field with its name on it', async () => {
  startOver();
  await renderRouter(ROUTES, { initialUrl: '/dashboard/withdraw' });
  await press('Email me a code');
  await type('6-digit code', '482');
  const box = screen.getByTestId('code-box', hidden);
  expect(within(box).getByText('6-digit code', hidden)).toBeTruthy();
  for (const digit of ['4', '8', '2'])
    expect(within(box).getByText(digit, hidden)).toBeTruthy();
});

test('once it is on its way, the one thing left to do is wide, at the foot', async () => {
  await openWithPin();
  await toPin();
  await type('Withdrawal PIN', PIN);
  await screen.findByText(/is on its way/);
  expect(screen.getByTestId('mark-good')).toBeOnTheScreen();
  const bar = within(screen.getAllByTestId('top-bar').at(-1)!);
  expect(bar.queryAllByRole('button')).toEqual([]);
  const foot = within(screen.getAllByTestId('page-foot').at(-1)!);
  await fireEvent.press(foot.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});

test('one that failed has its own thing to do there, and a cross', async () => {
  server.answers['GET /v1/me/withdrawals'] = () =>
    json({ data: { items: [FAILED], nextCursor: null } });
  await openWithPin(`/dashboard/withdraw?follow=${FAILED.payoutId}`);
  await screen.findByText(/didn’t reach your bank/);
  expect(screen.getByTestId('mark-bad')).toBeOnTheScreen();
  const foot = within(screen.getAllByTestId('page-foot').at(-1)!);
  expect(
    foot.getAllByRole('button').map((one) => one.props.accessibilityLabel),
  ).toEqual(['Check bank details']);
  const bar = within(screen.getAllByTestId('top-bar').at(-1)!);
  await fireEvent.press(bar.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});
