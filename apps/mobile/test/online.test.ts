import { isOnline, watchNetwork } from '~/native/online';

/** What the phone says about its network: asked once, and told about after that. */
type State = { isConnected: boolean; isInternetReachable: boolean };
const mockPhone: {
  answer: (state: State) => void;
  tell: (state: State) => void;
} = { answer: () => undefined, tell: () => undefined };
jest.mock('expo-network', () => ({
  getNetworkStateAsync: () =>
    new Promise<State>((resolve) => (mockPhone.answer = resolve)),
  addNetworkStateListener: (listener: (state: State) => void) => {
    mockPhone.tell = listener;
    return { remove: () => undefined };
  },
}));
const ON = { isConnected: true, isInternetReachable: true };
const OFF = { isConnected: false, isInternetReachable: false };
beforeAll(() => {
  // The page's own window, which src/native/boot.ts puts in place in the app.
  window.dispatchEvent = () => true;
});
const settle = () => new Promise((done) => setImmediate(done));

test('an answer that comes late never undoes what the phone has said since', async () => {
  watchNetwork();
  mockPhone.tell(ON);
  // iOS answers "no network" when it couldn't find out in five seconds.
  mockPhone.answer(OFF);
  await settle();
  expect(isOnline()).toBe(true);
  mockPhone.tell(OFF);
  expect(isOnline()).toBe(false);
  mockPhone.tell(ON);
  expect(isOnline()).toBe(true);
});

test('a phone that is offline when the app opens says so', async () => {
  watchNetwork();
  mockPhone.answer(OFF);
  await settle();
  expect(isOnline()).toBe(false);
});

// Android asks an address of Google's before it says the internet can be reached. On a network that blocks or
// delays that, TipMe still answers, so its word alone must not lock the app.
test('a network the phone couldn’t check is not offline', async () => {
  watchNetwork();
  mockPhone.tell({ isConnected: true, isInternetReachable: false });
  expect(isOnline()).toBe(true);
  mockPhone.answer({ isConnected: true, isInternetReachable: false });
  await settle();
  expect(isOnline()).toBe(true);
});
