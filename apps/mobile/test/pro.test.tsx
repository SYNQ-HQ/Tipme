import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import type { MyPro, ProPurchase } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';

const server = stubServer();
const buyings = () =>
  server.sent.filter((one) => one.url === '/v1/me/pro/purchases');

/** Someone on Free, with buying open. */
async function onFree(change: Partial<MyPro> = {}) {
  const [pro, profile] = await Promise.all([
    apiFetch<MyPro>('/v1/me/pro'),
    apiFetch<object>('/v1/me/profile'),
  ]);
  if (!pro.ok || !profile.ok) throw new Error('the demo has no plan');
  server.answers = {
    ...server.answers,
    'GET /v1/me/profile': () =>
      json({ data: { ...profile.data, plan: 'free' } }),
    'GET /v1/me/pro': () =>
      json({
        data: {
          ...pro.data,
          plan: 'free',
          source: null,
          current: null,
          next: null,
          billingOn: true,
          ...change,
        },
      }),
  };
}
const purchase = (status: ProPurchase['status']): ProPurchase => ({
  purchaseId: 'month',
  status,
  amountMinor: '500000',
  currency: 'NGN',
  checkoutUrl: status === 'PENDING' ? 'https://pay.example/month' : null,
  expiresAt: null,
  paidAt: null,
});

test('Pro says until when it is paid, and what is in it', async () => {
  const screen = await open('/dashboard/pro');
  await screen.findByText('You’re on Pro until 8 Jan');
  const said = wordsOn(screen);
  for (const words of ['Use what you’re paying for', 'What’s in Pro', 'Coming'])
    expect(said).toContain(words);
});

test('two taps make one purchase, and coming back is not being paid', async () => {
  await onFree();
  server.answers['POST /v1/me/pro/purchases'] = () =>
    json({ data: purchase('PENDING') }, 201);
  let status: ProPurchase['status'] = 'PENDING';
  server.answers['GET /v1/me/pro/purchases/month'] = () =>
    json({ data: purchase(status) });
  const browser = jest.spyOn(WebBrowser, 'openBrowserAsync');
  const screen = await open('/dashboard/pro');
  await fireEvent.press(await screen.findByRole('button', { name: 'Get Pro' }));
  const pay = await screen.findByRole('button', {
    name: 'Continue to payment',
  });
  await act(async () => {
    fireEvent.press(pay);
    fireEvent.press(pay);
  });
  // The demo's payment page is over at once: the server still says it isn't paid.
  await screen.findByText('We’re confirming your payment');
  expect(buyings()).toHaveLength(1);
  expect(browser).not.toHaveBeenCalled();
  expect(wordsOn(screen)).not.toContain('You’re on Pro');
  expect(wordsOn(screen)).not.toContain('Payment confirmed');

  status = 'FAILED';
  await act(async () => {
    window.dispatchEvent(new Event('pageshow'));
  });
  await screen.findByText('The payment didn’t go through');
});

test('paying from the balance asks for the PIN, and a wrong one keeps the sheet', async () => {
  const pro = await apiFetch<MyPro>('/v1/me/pro');
  if (!pro.ok) throw new Error('the demo has no plan');
  server.answers = {
    'GET /v1/me/pro': () =>
      json({ data: { ...pro.data, methods: ['card', 'balance'] } }),
    'GET /v1/me/collect': () => refused('NOT_FOUND', 404),
    'GET /v1/me/withdrawal-pin': () =>
      json({
        data: {
          required: true,
          set: true,
          locked: false,
          withdrawalsFrom: null,
          canReplaceFrom: null,
        },
      }),
    'POST /v1/me/pro/purchases': () =>
      json(
        {
          error: {
            code: 'WITHDRAWAL_PIN_WRONG',
            message: 'Wrong PIN',
            triesLeft: 4,
          },
        },
        422,
      ),
  };
  const screen = await open('/dashboard/pro');
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Pay for next month' }),
  );
  await fireEvent.press(
    await screen.findByRole('radio', { name: /My TipMe balance/ }),
  );
  await fireEvent.press(
    screen.getByRole('button', { name: 'Pay ₦5,000 from my balance' }),
  );
  await fireEvent.changeText(
    await screen.findByLabelText('Withdrawal PIN'),
    '2580',
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Pay ₦5,000' }));
  await waitFor(() =>
    expect(screen.getByLabelText('Withdrawal PIN').props.value).toBe(''),
  );
  expect(buyings()).toEqual([
    {
      url: '/v1/me/pro/purchases',
      body: { expectedAmountMinor: '500000', method: 'balance', pin: '2580' },
    },
  ]);
  expect(wordsOn(screen)).toMatch(/4 (more )?tries/);
});

test('a plan that didn’t load says nothing changed, and offers nothing to buy', async () => {
  server.answers = { 'GET /v1/me/pro': () => refused('INTERNAL_ERROR') };
  const screen = await open('/dashboard/pro');
  await screen.findByText('We couldn’t load your plan');
  expect(screen.queryByRole('button', { name: /Get Pro|Pay/ })).toBeNull();
});
