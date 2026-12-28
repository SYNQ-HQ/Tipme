import 'react-native-gesture-handler/jestSetup';

jest.mock('expo-sqlite/localStorage/install', () => {
  const kept = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) =>
        void kept.set(key, String(value)),
      removeItem: (key: string) => void kept.delete(key),
      clear: () => kept.clear(),
    },
  });
  return {};
});

jest.mock('react-native-keyboard-controller', () =>
  require('react-native-keyboard-controller/jest'),
);

jest.mock('react-native-webview', () => ({ WebView: () => null }));

// No notifications in a test: the demo's pretend phone answers, unless the test says so (phone-alerts.test.tsx).
jest.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  useLastNotificationResponse: () => null,
}));

// No store in a test: nothing is for sale unless the test says so (store.test.tsx).
jest.mock('expo-iap', () => ({
  initConnection: async () => false,
  fetchProducts: async () => [],
  getAvailablePurchases: async () => [],
  restorePurchases: async () => undefined,
  requestPurchase: async () => {
    throw Object.assign(new Error('no store'), { code: 'iap-not-available' });
  },
  finishTransaction: async () => undefined,
  purchaseUpdatedListener: () => ({ remove() {} }),
  purchaseErrorListener: () => ({ remove() {} }),
}));
