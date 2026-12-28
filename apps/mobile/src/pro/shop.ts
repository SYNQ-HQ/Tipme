import type { Purchase } from 'expo-iap';
import * as Iap from 'expo-iap';
import { Linking, Platform } from 'react-native';
import {
  PRO_STORE_APP_ID,
  PRO_STORE_PRODUCTS,
  type StoreName,
} from '@tipme/contracts';

/** This phone's own store: the only one the app may sell through, or name. */
export const PHONE_STORE: StoreName =
  Platform.OS === 'android' ? 'google' : 'apple';
const PRODUCT = PRO_STORE_PRODUCTS[PHONE_STORE];

/** Something the store says was bought. It proves nothing: our server asks the store itself. */
export interface Bought {
  /** What our server is sent: Apple's transaction id, or Google's purchase token. */
  id: string;
  /** Not paid yet: a parent is asked first, or it is paid for in cash at a shop. */
  waiting: boolean;
  purchase: Purchase | null;
}
export interface StorePrice {
  /** As the store writes it, in the person's own currency. */
  shown: string;
  /** In kobo; null in any other currency. */
  nairaMinor: string | null;
}
export interface Ears {
  bought: (what: Bought) => void;
  refused: (code: string) => void;
}
/** What the app asks of a store. The demo has a pretend one (demo/shop.ts). */
export interface Shop {
  listen: (ears: Ears) => () => void;
  price: () => Promise<StorePrice | null>;
  /** Opens the store's own sheet. Throws the store's refusal, with its `code`. */
  buy: (account: string) => Promise<Bought[]>;
  /** Pro this store account holds now. `ask`: go and look afresh, which may ask for its password. */
  held: (ask: boolean) => Promise<Bought[]>;
  /** Our server has it: the store may stop telling us. */
  finish: (what: Bought) => Promise<void>;
  /** Where the store lets people change or cancel it. */
  manage: () => Promise<void>;
}

export const codeOf = (error: unknown): string =>
  String((error as { code?: unknown } | null)?.code ?? 'unknown');

/** One connection for the app's life; a try that failed is made again the next time it is needed. */
let connecting: Promise<unknown> | null = null;
const connected = () =>
  (connecting ??= Iap.initConnection().catch((error: unknown) => {
    connecting = null;
    throw error;
  }));

const ours = (found: unknown): Bought[] =>
  ([found ?? []].flat() as Purchase[]).flatMap((purchase) => {
    const id =
      PHONE_STORE === 'apple'
        ? (purchase.transactionId ?? purchase.id)
        : purchase.purchaseToken;
    return purchase.productId === PRODUCT && id
      ? [{ id, waiting: purchase.purchaseState === 'pending', purchase }]
      : [];
  });

/** Google sells a subscription by its offer, read with the price. Pro has one: the plain month. */
let offer: string | undefined;

export const shop: Shop = {
  listen: ({ bought, refused }) => {
    const heard = [
      Iap.purchaseUpdatedListener((purchase) => ours(purchase).forEach(bought)),
      Iap.purchaseErrorListener((error) => refused(codeOf(error))),
    ];
    // Purchases the store still owes us an answer about arrive once it is connected.
    void connected().catch(() => undefined);
    return () => heard.forEach((one) => one.remove());
  },
  price: async () => {
    await connected();
    const found = (await Iap.fetchProducts({
      skus: [PRODUCT],
      type: 'subs',
    })) as Iap.ProductSubscription[] | null;
    const product = found?.find((one) => one.id === PRODUCT);
    if (!product) return null;
    offer =
      product.platform === 'android'
        ? (product.subscriptionOffers[0]?.offerTokenAndroid ?? undefined)
        : undefined;
    return {
      shown: product.displayPrice,
      nairaMinor:
        product.currency === 'NGN' && product.price
          ? String(Math.round(product.price * 100))
          : null,
    };
  },
  buy: async (account) => {
    await connected();
    return ours(
      await Iap.requestPurchase({
        type: 'subs',
        request: {
          apple: { sku: PRODUCT, appAccountToken: account },
          google: {
            skus: [PRODUCT],
            obfuscatedAccountId: account,
            ...(offer
              ? { subscriptionOffers: [{ sku: PRODUCT, offerToken: offer }] }
              : {}),
          },
        },
      }),
    );
  },
  held: async (ask) => {
    await connected();
    if (ask) await Iap.restorePurchases();
    return ours(await Iap.getAvailablePurchases());
  },
  finish: async ({ purchase }) => {
    if (purchase)
      await Iap.finishTransaction({ purchase, isConsumable: false });
  },
  manage: async () => {
    await Linking.openURL(
      PHONE_STORE === 'apple'
        ? 'https://apps.apple.com/account/subscriptions'
        : `https://play.google.com/store/account/subscriptions?sku=${PRODUCT}&package=${PRO_STORE_APP_ID}`,
    );
  },
};
