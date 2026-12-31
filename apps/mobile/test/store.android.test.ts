import type * as Iap from 'expo-iap';
import type * as Native from 'react-native';
import type { Shop } from '~/pro/shop';

jest.mock('expo-iap', () => ({
  initConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(),
  getAvailablePurchases: jest.fn(),
  requestPurchase: jest.fn(async () => []),
  finishTransaction: jest.fn(async () => undefined),
}));
let iap: jest.Mocked<typeof Iap>;
let Linking: typeof Native.Linking;
let shop: Shop;
// The phone is known when the files are first read, so they are read again as an Android's.
beforeAll(() => {
  jest.resetModules();
  const native = jest.requireActual<typeof Native>('react-native');
  native.Platform.OS = 'android' as never;
  ({ Linking } = native);
  iap = jest.requireMock('expo-iap');
  ({ shop } = jest.requireActual<{ shop: Shop }>('~/pro/shop'));
});

test('on Android it is Google’s product, by its offer, for this page', async () => {
  iap.fetchProducts.mockResolvedValue([
    {
      id: 'pro_month',
      platform: 'android',
      displayPrice: 'GH₵45.00',
      price: 45,
      currency: 'GHS',
      subscriptionOffers: [{ offerTokenAndroid: 'the-offer' }],
    },
  ] as never);
  // Another currency is shown as it is, and never counted as naira.
  expect(await shop.price()).toEqual({ shown: 'GH₵45.00', nairaMinor: null });
  await shop.buy('the-page');
  expect(iap.requestPurchase).toHaveBeenCalledWith(
    expect.objectContaining({
      request: expect.objectContaining({
        google: {
          skus: ['pro_month'],
          obfuscatedAccountId: 'the-page',
          subscriptionOffers: [{ sku: 'pro_month', offerToken: 'the-offer' }],
        },
      }),
    }),
  );
});

test('our server is sent Google’s token, and cash not paid yet is still waiting', async () => {
  const one = (more: object) => ({
    id: 'GPA.1',
    transactionId: 'GPA.1',
    productId: 'pro_month',
    purchaseState: 'purchased',
    purchaseToken: 'token-1',
    ...more,
  });
  iap.getAvailablePurchases.mockResolvedValue([
    one({}),
    one({ purchaseToken: 'token-2', purchaseState: 'pending' }),
    one({ purchaseToken: null }),
  ] as never);
  expect(
    (await shop.held(false)).map(({ id, waiting }) => [id, waiting]),
  ).toEqual([
    ['token-1', false],
    ['token-2', true],
  ]);
});

test('it is changed in Google Play, at this subscription', async () => {
  const go = jest
    .spyOn(Linking, 'openURL')
    .mockResolvedValue(undefined as never);
  await shop.manage();
  expect(go).toHaveBeenCalledWith(
    'https://play.google.com/store/account/subscriptions?sku=pro_month&package=xyz.usetipme.app',
  );
});
