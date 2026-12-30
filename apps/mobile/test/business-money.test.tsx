import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import { startOver } from './made-up';
import { BUSINESS } from './made-up/parts/business';
import { open, wordsOn, ROUTES } from './open';

// The iPhone has its own pages for these, and their own tests (business*.ios.test.tsx).
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

const AT = `/dashboard/business?business=${BUSINESS.id}&part=money`;
const AMOUNT = 'Amount to withdraw, in naira';
const PIN = '4829';
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});

/** Every withdrawal asked for, and what the server is made to say to it. */
function watch(answer?: () => Promise<Response>) {
  const asked: { key: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST' && input.endsWith('/withdrawals')) {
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
const press = async (name: string | RegExp) =>
  fireEvent.press(screen.getByRole('button', { name }));
async function openWithPin(before?: () => void) {
  startOver();
  const set = await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: PIN },
  });
  expect(set.ok).toBe(true);
  before?.();
  await renderRouter(ROUTES, { initialUrl: AT });
}
async function toPin() {
  await screen.findByText('Ready to withdraw');
  await press('Withdraw');
  await screen.findByLabelText(AMOUNT);
}

onAndroid(
  'an owner withdraws the business’s share, and the balance is lower after',
  async () => {
    await openWithPin();
    await toPin();
    // It opens on everything that can go.
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '38,650');
    await fireEvent.changeText(screen.getByLabelText(AMOUNT), '20000');
    await fireEvent.changeText(screen.getByLabelText('Withdrawal PIN'), PIN);
    const asked = watch();
    await press('Withdraw ₦20,000');
    await screen.findByText('On its way');
    expect(asked).toHaveLength(1);
    expect(asked[0]?.body).toMatchObject({ amountMinor: '2000000', pin: PIN });
    await press('Done');
    await waitFor(() => expect(wordsOn(screen)).toContain('₦18,650'));
  },
);

/** The quote, with some of it changed. */
function quoted(more: Record<string, unknown>) {
  const at = `/v1/me/businesses/${BUSINESS.id}/withdrawal-quote`;
  const made = globalThis.fetch;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const response = await made(input, init);
    if (!input.endsWith(at)) return response;
    const { data } = (await response.json()) as { data: object };
    return new Response(JSON.stringify({ data: { ...data, ...more } }), {
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}
onAndroid(
  'a business over its limit for a day is told so, and how much can go now',
  async () => {
    await openWithPin(() =>
      quoted({
        withdrawableMinor: '3000000',
        dailyLimit: { limitMinor: '3000000', leftMinor: '3000000' },
      }),
    );
    await screen.findByText(/can withdraw up to ₦30,000 a day/);
    await press('Withdraw');
    await fireEvent.changeText(await screen.findByLabelText(AMOUNT), '35000');
    await screen.findByText(
      'That’s over today’s limit. You can withdraw up to ₦30,000 now.',
    );
  },
);

onAndroid(
  'two presses send one withdrawal, and the sheet can’t be closed until the answer is back',
  async () => {
    await openWithPin();
    await toPin();
    await fireEvent.changeText(screen.getByLabelText('Withdrawal PIN'), PIN);
    let answer: (response: Response) => void = () => undefined;
    const asked = watch(() => new Promise((resolve) => (answer = resolve)));
    const send = screen.getByRole('button', { name: 'Withdraw ₦38,650' });
    await fireEvent.press(send);
    await fireEvent.press(send);
    await waitFor(() => expect(asked).toHaveLength(1));
    await press('Close');
    expect(screen.getByLabelText(AMOUNT)).toBeTruthy();
    // No answer that can be read: a second try is the same request.
    answer(new Response('', { status: 502 }));
    await waitFor(() =>
      expect(screen.getByLabelText('Withdrawal PIN')).toHaveProp('value', ''),
    );
    await fireEvent.changeText(screen.getByLabelText('Withdrawal PIN'), PIN);
    await press('Withdraw ₦38,650');
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]?.key).toBe(asked[0]?.key);
    answer(new Response('', { status: 502 }));
  },
);

onAndroid('a wrong PIN is said at the PIN, and nothing leaves', async () => {
  await openWithPin();
  await toPin();
  await fireEvent.changeText(screen.getByLabelText('Withdrawal PIN'), '1111');
  watch(async () =>
    Response.json(
      { error: { code: 'WITHDRAWAL_PIN_WRONG', triesLeft: 4 } },
      { status: 400 },
    ),
  );
  await press('Withdraw ₦38,650');
  await screen.findByText(/4 tries left/);
  expect(screen.queryByText('On its way')).toBeNull();
});

test('with no PIN yet, setting one stands before the amount', async () => {
  await open(AT);
  await screen.findByText('Ready to withdraw');
  await press('Withdraw');
  await screen.findByText('Set a withdrawal PIN');
  expect(screen.queryByLabelText(AMOUNT)).toBeNull();
});

onAndroid(
  'hidden amounts stay hidden, down to the button that sends them',
  async () => {
    writeAmountsHidden(true);
    await openWithPin();
    await toPin();
    expect(screen.getByLabelText(AMOUNT)).toHaveProp('value', '');
    expect(wordsOn(screen)).not.toMatch(/38,650|4,200/);
    // The fee is the same for everyone, so it stays in sight.
    expect(wordsOn(screen)).toMatch(/₦\s?50/);
  },
);

onAndroid(
  'another bank account takes a code, and withdrawals wait a day after it',
  async () => {
    await open(AT);
    await screen.findByText('Pretend bank ••4417');
    expect(wordsOn(screen)).toContain(
      'withdrawals wait 24 hours after a change',
    );
    await press('Change bank account');
    await screen.findByLabelText('Account number');
    await press('Keep my current account');
    expect(screen.queryByLabelText('Account number')).toBeNull();
  },
);
