import '~/native/boot';
import { Platform } from 'react-native';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { answer, churchAs, forgetAnswers, MONEY } from './giving-help';
import { open, wordsOn } from './open';

// The iPhone's own pages have their own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

const MINE = '/dashboard/giving?part=money';
afterEach(forgetAnswers);

async function toCode() {
  const screen = await open(MINE);
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Withdraw' }),
  );
  const sheet = within(await screen.findByTestId('giving-withdraw'));
  await sheet.findByText('Zenith Bank ••4821');
  await fireEvent.changeText(sheet.getByTestId('giving-amount'), '20000');
  await fireEvent.press(sheet.getByRole('button', { name: 'Continue' }));
  await fireEvent.changeText(
    await sheet.findByLabelText('6-digit code'),
    '123456',
  );
  return { screen, sheet };
}

onAndroid(
  'Money says what is ready, the bank, each withdrawal and how it adds up',
  async () => {
    const screen = await open(MINE);
    await screen.findByText('Ready to withdraw');
    await screen.findByText('Zenith Bank ••4821');
    await screen.findByText(/₦150,000/);
    screen.getByText('Since the start');
    screen.getByText('Not ready yet');
  },
);
onAndroid(
  'a withdrawal says it is on its way only once the server took it, after the emailed code',
  async () => {
    const sent = answer('POST', `${MONEY}/withdrawals`, () => ({
      data: { reference: 'TMW-1', parts: [] },
    }));
    const { sheet } = await toCode();
    sheet.getByText(/Once sent, a withdrawal can’t be cancelled/);
    await fireEvent.press(
      sheet.getByRole('button', { name: 'Withdraw ₦20,000' }),
    );
    await sheet.findByText('On its way');
    sheet.getByText('₦19,950');
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0]![0].body).toMatchObject({
      amountMinor: '2000000',
      emailCode: '123456',
    });
  },
);
onAndroid(
  'no answer to a withdrawal is never called done, and asking again is the same request',
  async () => {
    const keys: string[] = [];
    const plain = globalThis.fetch;
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && String(url).endsWith('/withdrawals')) {
        keys.push(new Headers(init.headers).get('idempotency-key') ?? '');
        throw new TypeError('Network request failed');
      }
      return plain(url, init);
    }) as typeof fetch;
    try {
      const { screen, sheet } = await toCode();
      await fireEvent.press(
        sheet.getByRole('button', { name: 'Withdraw ₦20,000' }),
      );
      await sheet.findByText('We’re not sure it went through');
      await fireEvent.press(
        sheet.getByRole('button', { name: 'See withdrawals' }),
      );
      await waitFor(() =>
        expect(screen.queryByTestId('giving-withdraw')).toBeNull(),
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Withdraw' }));
      const again = within(await screen.findByTestId('giving-withdraw'));
      await again.findByText('Zenith Bank ••4821');
      await fireEvent.changeText(again.getByTestId('giving-amount'), '20000');
      await fireEvent.press(again.getByRole('button', { name: 'Continue' }));
      await fireEvent.changeText(
        await again.findByLabelText('6-digit code'),
        '654321',
      );
      await fireEvent.press(
        again.getByRole('button', { name: 'Withdraw ₦20,000' }),
      );
      await waitFor(() => expect(keys).toHaveLength(2));
      expect(keys[0]).toBeTruthy();
      expect(keys[1]).toBe(keys[0]);
    } finally {
      globalThis.fetch = plain;
    }
  },
);
onAndroid(
  'Finance sees the money and no way to withdraw or change the bank',
  async () => {
    await churchAs({ role: 'finance' });
    const screen = await open(MINE);
    await screen.findByText(
      'Only the owner, and HQ admins they choose, can withdraw.',
    );
    await screen.findByText('Zenith Bank ••4821');
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Bank account/ })).toBeNull();
  },
);
onAndroid(
  'someone who may not see a part is taken to the first page',
  async () => {
    await churchAs({ role: 'viewer' });
    const screen = await open(MINE);
    await screen.findByText('Given this month');
    expect(wordsOn(screen)).not.toContain('Ready to withdraw');
    expect(screen.queryByText('Plan')).toBeNull();
  },
);
onAndroid(
  'hiding amounts hides what was given, its bars’ words and the ready amount',
  async () => {
    writeAmountsHidden(true);
    try {
      const screen = await open('/dashboard/giving?part=given');
      await screen.findByText('What it was for');
      expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
      expect(
        screen.getByRole('image', { name: /one bar for each day/ }).props
          .accessibilityLabel,
      ).not.toMatch(/₦/);
    } finally {
      await act(async () => writeAmountsHidden(false));
    }
  },
);
