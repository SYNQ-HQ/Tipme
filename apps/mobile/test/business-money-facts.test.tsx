import '~/native/boot';
import { fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { BUSINESS } from './made-up/parts/business';
import { open } from './open';

const AT = `/dashboard/business?business=${BUSINESS.id}&part=money`;
const AMOUNT = 'Amount to withdraw, in naira';
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});

const press = async (name: string | RegExp) =>
  fireEvent.press(screen.getByRole('button', { name }));

test('with no PIN yet, setting one stands before the amount', async () => {
  await open(AT);
  await screen.findByText('Ready to withdraw');
  await press('Withdraw');
  await screen.findByText('Set a withdrawal PIN');
  expect(screen.queryByLabelText(AMOUNT)).toBeNull();
});
