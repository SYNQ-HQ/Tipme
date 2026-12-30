import 'react-native-gesture-handler/jestSetup';
import { Dimensions, Platform } from 'react-native';

// React Native's own pretend window is as wide as a small tablet, where Android lays a page out for one.
if (Platform.OS === 'android') {
  const phone = { width: 412, height: 915, scale: 2.625, fontScale: 1 };
  Dimensions.set({ window: phone, screen: phone });
}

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

// A tab that isn't the one open is off the screen, for eyes and screen readers alike: the phone takes it away.
const mockTab = (own: { default: string }) => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: (props: { pointerEvents?: string }) =>
      createElement(own.default, {
        ...props,
        'aria-hidden': props.pointerEvents === 'none',
      } as never),
  };
};
jest.mock(
  'react-native-screens/lib/commonjs/fabric/tabs/TabsScreenIOSNativeComponent',
  () =>
    mockTab(
      jest.requireActual(
        'react-native-screens/lib/commonjs/fabric/tabs/TabsScreenIOSNativeComponent',
      ),
    ),
);
jest.mock(
  'react-native-screens/lib/commonjs/fabric/tabs/TabsScreenAndroidNativeComponent',
  () =>
    mockTab(
      jest.requireActual(
        'react-native-screens/lib/commonjs/fabric/tabs/TabsScreenAndroidNativeComponent',
      ),
    ),
);

// Held down, a row shows what can be done with it: here its choices are always there to be pressed.
jest.mock('expo-router/build/link/preview/native', () => {
  const own = jest.requireActual<object>(
    'expo-router/build/link/preview/native',
  );
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    ...own,
    NativeLinkPreview: (props: object) =>
      createElement('HeldRow', {
        children: (props as { children: object }).children,
      } as never),
    NativeLinkPreviewAction: (props: object) =>
      createElement('HeldChoice', props as never),
  };
});

// Nor can one be swiped here: what is behind it stands beside it.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({
      children,
      renderRightActions,
    }: {
      children: unknown;
      renderRightActions?: (...given: unknown[]) => unknown;
    }) =>
      createElement(
        'SwipedRow',
        null,
        children as never,
        renderRightActions?.(null, null, { close() {} }) as never,
      ),
  };
});

// Android's own menu comes up over the page at a touch: here what it offers is always there (test/menus-shown.ts).
jest.mock('~/ui/menu-box', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    spotOf: () => undefined,
    MenuBox: ({ groups, kind }: { groups: unknown; kind: string }) =>
      createElement('MenuShown', { groups, kind } as never),
  };
});

// A menu a button opens: its choices are kept on it (test/pull.ts presses one).
jest.mock('@expo/ui/community/menu', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    MenuView: ({ children, ...props }: { children: unknown }) =>
      createElement('PullMenu', props as never, children as never),
  };
});

// The phone's own date and time.
jest.mock('@expo/ui/community/datetime-picker', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: (props: object) => createElement('DatePicked', props as never),
  };
});

jest.mock('react-native-webview', () => ({ WebView: () => null }));

// The app is built for this address, where made-up people answer for TipMe (made-up/): under the app's own
// fetch, and on its live stream.
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { api: 'https://api.test' } } },
}));
globalThis.fetch = ((...asked: Parameters<typeof fetch>) =>
  (jest.requireActual('./made-up') as typeof import('./made-up')).madeUpServer(
    ...asked,
  )) as typeof fetch;
jest.mock('expo/fetch', () => ({
  fetch: (
    jest.requireActual('./made-up/stream') as typeof import('./made-up/stream')
  ).madeUpStream,
}));

// Nor is a phone or a store asked for anything, unless the test says so (phone-alerts.test.tsx, store.ios.test.tsx).
jest.mock('~/alerts/phone', () => ({
  ...jest.requireActual<object>('~/alerts/phone'),
  phone: (
    jest.requireActual('./made-up/phone') as typeof import('./made-up/phone')
  ).madeUpPhone,
}));
jest.mock('~/pro/shop', () => ({
  ...jest.requireActual<object>('~/pro/shop'),
  shop: (
    jest.requireActual('./made-up/shop') as typeof import('./made-up/shop')
  ).madeUpShop,
}));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: () => undefined,
  useLastNotificationResponse: () => null,
}));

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

// Android hands a file to other apps through this one.
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));
beforeEach(() => {
  const { shareAsync } =
    jest.requireMock<typeof import('expo-sharing')>('expo-sharing');
  if (jest.isMockFunction(shareAsync)) shareAsync.mockClear();
});
