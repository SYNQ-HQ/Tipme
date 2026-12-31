import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import * as Iap from 'expo-iap';
import { Linking } from 'react-native';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import type { MyPro } from '@tipme/contracts';
import { startPurchase, payFromBalance } from '@/lib/pro-buy';
import { apiFetch } from '@/lib/session-client';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';
import { Ask } from '~/ui/ask';

// The made-up store (setup.ts) gives way to the real one, with the phone's half of it acted out here.
jest.mock('~/pro/shop', () => jest.requireActual('~/pro/shop'));
type Heard<T> = (what: T) => void;
const heard = {
  bought: null as Heard<unknown> | null,
  refused: null as Heard<{ code: string }> | null,
};
jest.mock('expo-iap', () => ({
  initConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(),
  getAvailablePurchases: jest.fn(),
  restorePurchases: jest.fn(async () => undefined),
  requestPurchase: jest.fn(),
  finishTransaction: jest.fn(async () => undefined),
  purchaseUpdatedListener: jest.fn(),
  purchaseErrorListener: jest.fn(),
}));
const iap = jest.mocked(Iap);

const PRODUCT = 'xyz.usetipme.app.pro.month';
const ACCOUNT = '5b0f7c1e-6f0a-4a63-9a0c-0f6d6a7a1111';
const SOLD = {
  id: '2000000123',
  transactionId: '2000000123',
  productId: PRODUCT,
  purchaseState: 'purchased',
  purchaseToken: 'a.signed.receipt',
};
const TOLD = 'POST /v1/me/pro/store-purchases';
const server = stubServer();
const told = () =>
  server.sent
    .filter((one) => one.url === '/v1/me/pro/store-purchases')
    .map((one) => one.body);
const paid = () =>
  server.sent.filter((one) => one.url === '/v1/me/pro/purchases');

const month = (paidBy: string) => ({
  startsAt: '2026-12-28T09:00:00.000Z',
  endsAt: '2099-01-28T09:00:00.000Z',
  graceEndsAt: '2099-01-28T09:00:00.000Z',
  paidBy,
});
const DAY = 86_400_000;
/** A website month that ended yesterday, in its days of grace. */
const ENDED = {
  ...month('card'),
  endsAt: new Date(Date.now() - DAY).toISOString(),
  graceEndsAt: new Date(Date.now() + 2 * DAY).toISOString(),
};
const IN_STORE = {
  plan: 'pro',
  source: 'paid',
  current: month('app_store'),
  store: {
    name: 'apple',
    renews: true,
    paidUntil: '2099-01-28T09:00:00.000Z',
    paymentFailed: false,
  },
} as unknown as Partial<MyPro>;

/** The person's plan, read again each time, so a test can move it on. */
async function planIs(change: Partial<MyPro>) {
  const [pro, profile] = await Promise.all([
    apiFetch<MyPro>('/v1/me/pro'),
    apiFetch<object>('/v1/me/profile'),
  ]);
  if (!pro.ok || !profile.ok) throw new Error('there is no plan');
  let now: Partial<MyPro> = {
    plan: 'free',
    source: null,
    current: null,
    next: null,
    store: null,
    openPurchase: null,
    autoRenew: { available: false, on: false, refused: false },
    billingOn: true,
    storeSales: {
      account: ACCOUNT,
      products: { apple: PRODUCT, google: 'pro_month' },
    },
    ...change,
  };
  server.answers['GET /v1/me/pro'] = () =>
    json({ data: { ...pro.data, ...now } });
  server.answers['GET /v1/me/profile'] = () =>
    json({ data: { ...profile.data, plan: now.plan } });
  return (next: Partial<MyPro>) => {
    now = { ...now, ...next };
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  iap.fetchProducts.mockResolvedValue([
    {
      id: PRODUCT,
      platform: 'ios',
      displayPrice: '₦5,900.00',
      price: 5900,
      currency: 'NGN',
    },
  ] as never);
  iap.getAvailablePurchases.mockResolvedValue([]);
  iap.purchaseUpdatedListener.mockImplementation((listen) => {
    heard.bought = listen as never;
    return { remove: () => (heard.bought = null) } as never;
  });
  iap.purchaseErrorListener.mockImplementation((listen) => {
    heard.refused = listen as never;
    return { remove: () => (heard.refused = null) } as never;
  });
});
const getPro = { name: 'Get Pro' };
/** The store's own, kobo and all. */
const PRICE = /₦5,900 ?\.00 a month/g;
const words = (what: string | RegExp) =>
  typeof what === 'string'
    ? expect.stringContaining(what)
    : expect.stringMatching(what);
const says = (
  screen: Awaited<ReturnType<typeof open>>,
  what: string | RegExp,
) => waitFor(() => expect(wordsOn(screen)).toEqual(words(what)));

test('Pro is sold at the store’s own price, and is on only once our server has checked it', async () => {
  const becomes = await planIs({});
  iap.requestPurchase.mockResolvedValue([SOLD] as never);
  let answer = (_: Response) => undefined as void;
  server.answers[TOLD] = () =>
    new Promise<Response>((resolve) => (answer = resolve));
  const screen = await open('/dashboard/pro');
  await says(screen, PRICE);
  expect(wordsOn(screen).match(PRICE)).toHaveLength(1);
  await says(screen, 'Renews monthly. Cancel in the App Store.');
  expect(screen.getByRole('link', { name: 'Terms' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Privacy' })).toBeTruthy();
  await fireEvent.press(await screen.findByRole('button', getPro));
  await waitFor(() =>
    expect(told()).toEqual([{ store: 'apple', purchase: '2000000123' }]),
  );
  expect(iap.requestPurchase).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'subs',
      request: expect.objectContaining({
        apple: { sku: PRODUCT, appAccountToken: ACCOUNT },
      }),
    }),
  );
  expect(iap.finishTransaction).not.toHaveBeenCalled();
  expect(wordsOn(screen)).not.toContain('You’re on Pro');
  becomes(IN_STORE);
  await act(async () => answer(json({ data: { plan: 'pro' } })));
  await screen.findByText('You’re on Pro');
  expect(screen.getAllByText('You’re on Pro')).toHaveLength(1);
  expect(iap.finishTransaction).toHaveBeenCalledTimes(1);
  expect(paid()).toEqual([]);
});

test('the price stays in sight while the person’s own money is hidden', async () => {
  await planIs({});
  writeAmountsHidden(true);
  try {
    await says(await open('/dashboard/pro'), PRICE);
  } finally {
    writeAmountsHidden(false);
  }
});

test('two taps, and the store telling it twice, are one purchase', async () => {
  await planIs({});
  let give = (_: unknown) => undefined as void;
  iap.requestPurchase.mockReturnValue(
    new Promise((resolve) => (give = resolve)) as never,
  );
  server.answers[TOLD] = () => json({ data: { plan: 'pro' } });
  const screen = await open('/dashboard/pro');
  const button = await screen.findByRole('button', getPro);
  await act(async () => {
    fireEvent.press(button);
    fireEvent.press(button);
  });
  expect(iap.requestPurchase).toHaveBeenCalledTimes(1);
  await act(async () => {
    heard.bought!(SOLD);
    give([SOLD]);
  });
  await waitFor(() => expect(iap.finishTransaction).toHaveBeenCalled());
  expect(told()).toHaveLength(1);
});

test('paid at the store but not answered here: it is kept, said, and sent again', async () => {
  await planIs({});
  iap.requestPurchase.mockResolvedValue([SOLD] as never);
  server.answers[TOLD] = () => refused('STORE_UNAVAILABLE', 503);
  const screen = await open('/dashboard/pro');
  await fireEvent.press(await screen.findByRole('button', getPro));
  await screen.findByText('We’re confirming your payment');
  expect(iap.finishTransaction).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', getPro)).toBeNull();

  iap.getAvailablePurchases.mockResolvedValue([SOLD] as never);
  server.answers[TOLD] = () => json({ data: { plan: 'pro' } });
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  await waitFor(() => expect(iap.finishTransaction).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.queryByText('We’re confirming your payment')).toBeNull(),
  );
});

test('nothing left at the store: it stops saying a payment is being confirmed', async () => {
  await planIs({});
  iap.requestPurchase.mockResolvedValue([SOLD] as never);
  server.answers[TOLD] = () => refused('STORE_UNAVAILABLE', 503);
  const screen = await open('/dashboard/pro');
  await fireEvent.press(await screen.findByRole('button', getPro));
  await screen.findByText('We’re confirming your payment');
  // The store not answering says nothing about the payment.
  iap.getAvailablePurchases.mockRejectedValueOnce({ code: 'network-error' });
  await act(async () => void window.dispatchEvent(new Event('online')));
  expect(screen.getByText('We’re confirming your payment')).toBeTruthy();
  await act(async () => void window.dispatchEvent(new Event('online')));
  await screen.findByRole('button', getPro);
  expect(screen.queryByText('We’re confirming your payment')).toBeNull();
});

test('a payment the store never confirms ends in words, not in waiting for ever', async () => {
  await planIs({});
  iap.requestPurchase.mockResolvedValue([SOLD] as never);
  iap.getAvailablePurchases.mockImplementation(async () =>
    told().length > 0 ? ([SOLD] as never) : [],
  );
  server.answers[TOLD] = () => refused('STORE_PURCHASE_NOT_FOUND', 404);
  const screen = await open('/dashboard/pro');
  await fireEvent.press(await screen.findByRole('button', getPro));
  await screen.findByText('We’re confirming your payment');
  for (let times = 0; times < 4; times += 1)
    await act(async () => void window.dispatchEvent(new Event('online')));
  await says(screen, 'support@usetipme.xyz');
  expect(screen.queryByText('We’re confirming your payment')).toBeNull();
  const asked = told().length;
  await act(async () => void window.dispatchEvent(new Event('online')));
  expect(told()).toHaveLength(asked);
  // Never told it was delivered, so the store goes on holding it.
  expect(iap.finishTransaction).not.toHaveBeenCalled();
});

test('closing the store’s sheet says nothing; a real refusal is said', async () => {
  await planIs({});
  iap.requestPurchase.mockRejectedValue({ code: 'user-cancelled' });
  const screen = await open('/dashboard/pro');
  const before = async () => screen.findByRole('button', getPro);
  await fireEvent.press(await before());
  await waitFor(() => expect(iap.requestPurchase).toHaveBeenCalledTimes(1));
  expect(wordsOn(screen)).not.toMatch(/couldn’t|try again/i);
  iap.requestPurchase.mockRejectedValue({ code: 'purchase-error' });
  await fireEvent.press(await before());
  await says(screen, 'The App Store couldn’t finish this');
  expect(told()).toEqual([]);
});

test('a purchase waiting for someone’s approval isn’t Pro yet, and isn’t offered twice', async () => {
  await planIs({});
  iap.requestPurchase.mockRejectedValue({ code: 'deferred-payment' });
  const screen = await open('/dashboard/pro');
  await fireEvent.press(await screen.findByRole('button', getPro));
  await screen.findByText('Your purchase is waiting');
  expect(screen.queryByRole('button', getPro)).toBeNull();
  expect(told()).toEqual([]);
  // Apple never tells an app it was declined, so the person can.
  await fireEvent.press(screen.getByRole('button', { name: 'Start again' }));
  await screen.findByRole('button', getPro);
});

test('approved, but our server can’t answer yet: it is confirming, not waiting', async () => {
  await planIs({});
  iap.requestPurchase.mockRejectedValue({ code: 'deferred-payment' });
  const screen = await open('/dashboard/pro');
  await fireEvent.press(await screen.findByRole('button', getPro));
  await screen.findByText('Your purchase is waiting');
  server.answers[TOLD] = () => refused('STORE_UNAVAILABLE', 503);
  await act(async () => heard.bought!(SOLD));
  await screen.findByText('We’re confirming your payment');
});

test('a subscription that belongs to another page is said, and left alone', async () => {
  await planIs({});
  iap.requestPurchase.mockResolvedValue([SOLD] as never);
  server.answers[TOLD] = () => refused('STORE_PURCHASE_OTHER_ACCOUNT', 409);
  const screen = await open('/dashboard/pro');
  await fireEvent.press(await screen.findByRole('button', getPro));
  await says(screen, 'already pays for another TipMe page');
  expect(iap.finishTransaction).not.toHaveBeenCalled();
});

test('restoring says when there is nothing, and finds what there is', async () => {
  await planIs({});
  server.answers[TOLD] = () => json({ data: { plan: 'pro' } });
  const screen = await open('/dashboard/pro');
  const restore = async () =>
    fireEvent.press(
      await screen.findByRole('button', { name: 'Restore purchase' }),
    );
  await restore();
  await says(screen, 'We didn’t find a subscription to restore');
  iap.getAvailablePurchases.mockResolvedValue([
    { ...SOLD, productId: 'something.else' },
    SOLD,
  ] as never);
  await restore();
  await waitFor(() =>
    expect(told()).toEqual([{ store: 'apple', purchase: '2000000123' }]),
  );
  expect(iap.restorePurchases).toHaveBeenCalledTimes(2);
});

test('someone on Free whose store still holds their Pro gets it back without asking', async () => {
  await planIs({});
  iap.getAvailablePurchases.mockResolvedValue([SOLD] as never);
  server.answers[TOLD] = () => json({ data: { plan: 'pro' } });
  await open('/dashboard');
  await waitFor(() => expect(told()).toHaveLength(1));
  await waitFor(() => expect(iap.finishTransaction).toHaveBeenCalledTimes(1));
});

test('bought in a website month’s last days and the app closed: it is asked again on opening', async () => {
  await planIs({ plan: 'pro', source: 'paid', current: ENDED as never });
  iap.getAvailablePurchases.mockResolvedValue([SOLD] as never);
  server.answers[TOLD] = () => json({ data: { plan: 'pro' } });
  await open('/dashboard');
  await waitFor(() => expect(told()).toHaveLength(1));
  // Answered once, it isn't asked at every return.
  await act(async () => void window.dispatchEvent(new Event('online')));
  expect(told()).toHaveLength(1);
});

test('already on Pro, opening the app is no news', async () => {
  await planIs(IN_STORE);
  iap.getAvailablePurchases.mockResolvedValue([SOLD] as never);
  server.answers[TOLD] = () => json({ data: { plan: 'pro' } });
  const screen = await open('/dashboard/pro');
  await waitFor(() => expect(told()).toHaveLength(1));
  await screen.findByText('You’re on Pro');
  expect(screen.getAllByText('You’re on Pro')).toHaveLength(1);
});

test('a card payment started and not finished isn’t paid twice: the store waits until it lapses', async () => {
  const soon = new Date(Date.now() + 20 * 60_000).toISOString();
  const becomes = await planIs({
    openPurchase: {
      purchaseId: 'p1',
      status: 'PENDING',
      amountMinor: '500000',
      currency: 'NGN',
      checkoutUrl: 'https://example.com/pay',
      expiresAt: soon,
      paidAt: null,
    } as never,
  });
  const screen = await open('/dashboard/pro');
  await says(screen, 'You started paying for Pro with a card');
  expect(screen.queryByRole('button', getPro)).toBeNull();
  expect(wordsOn(screen)).not.toContain('isn’t available');
  becomes({
    openPurchase: {
      purchaseId: 'p1',
      status: 'PENDING',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    } as never,
  });
  await act(
    async () =>
      void window.dispatchEvent(
        Object.assign(new Event('pageshow'), { persisted: true }),
      ),
  );
  await screen.findByRole('button', getPro);
});

test('a price that didn’t load is tried again from the screen', async () => {
  await planIs({});
  iap.fetchProducts.mockResolvedValueOnce([] as never);
  const screen = await open('/dashboard/pro');
  await says(screen, 'We couldn’t get the price from the App Store');
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await says(screen, PRICE);
  await screen.findByRole('button', getPro);
});

test('where it isn’t on sale, the plan is shown, and nothing sells it or sends anyone elsewhere', async () => {
  await planIs({ storeSales: null });
  const screen = await open('/dashboard/pro');
  await screen.findByText('Pro isn’t available in the app yet.');
  expect(screen.getByRole('link', { name: 'Everything in Pro' })).toBeTruthy();
  expect(screen.queryByRole('button', getPro)).toBeNull();
  expect(wordsOn(screen)).not.toMatch(
    /on (the|our) website|card or bank|pay for/i,
  );
});

test('Pro paid through this phone’s store is changed there', async () => {
  await planIs(IN_STORE);
  const go = jest
    .spyOn(Linking, 'openURL')
    .mockResolvedValue(undefined as never);
  const screen = await open('/dashboard/settings/plan');
  await says(screen, 'It renews on 28 Jan');
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Manage in the App Store' }),
  );
  expect(go).toHaveBeenCalledWith(
    'https://apps.apple.com/account/subscriptions',
  );
  expect(screen.queryByText('Go back to Free')).toBeNull();
});

test('a failed renewal sends them to the store, never to buy again', async () => {
  await planIs({
    store: {
      name: 'apple',
      renews: true,
      paidUntil: '2026-12-20T09:00:00.000Z',
      paymentFailed: true,
    },
  });
  const screen = await open('/dashboard/pro');
  await says(screen, 'The App Store couldn’t take your payment');
  await screen.findByRole('button', { name: 'Manage in the App Store' });
  expect(screen.queryByRole('button', getPro)).toBeNull();
});

test('a month paid on the web is only described here: nothing asks for a payment', async () => {
  await planIs({
    plan: 'pro',
    source: 'paid',
    current: month('card') as never,
  });
  for (const at of ['/dashboard/pro', '/dashboard/settings/plan']) {
    const screen = await open(at);
    await says(screen, 'You’re on Pro until 28 Jan');
    expect(wordsOn(screen)).not.toMatch(
      /\bpay (for|by|now)\b|on (the|our) website/i,
    );
    expect(screen.queryByRole('button', getPro)).toBeNull();
    await screen.unmount();
  }
});

test('when that month has ended, the store can carry Pro on', async () => {
  await planIs({ plan: 'pro', source: 'paid', current: ENDED as never });
  const screen = await open('/dashboard/pro');
  await screen.findByText('Your Pro month has ended');
  await screen.findByRole('button', getPro);
  expect(wordsOn(screen)).not.toMatch(/\bpay (for|by|now)\b/i);
});

test('the website’s own ways to pay do nothing from the app', async () => {
  await planIs({});
  expect(await startPurchase('500000')).toMatchObject({ ok: false });
  expect(
    await payFromBalance('500000', { current: null, next: null }, '1234'),
  ).toMatchObject({ ok: false });
  expect(paid()).toEqual([]);
});

test('closing the account says the store goes on charging', async () => {
  await planIs(IN_STORE);
  server.answers['GET /v1/me/dashboard'] = () =>
    json({
      data: {
        availableMinor: '0',
        confirmingMinor: '0',
        keptMinor: '0',
        onItsWayMinor: '0',
        refundHeldMinor: '0',
      },
    });
  const screen = await open('/dashboard/settings/data');
  const asked = jest.spyOn(Ask, 'alert').mockImplementation(() => {});
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Close account' }),
  );
  await waitFor(() =>
    expect(asked.mock.calls[0]?.[1]).toContain(
      'Your Pro is paid through the App Store',
    ),
  );
});
